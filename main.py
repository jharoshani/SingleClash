from __future__ import annotations

import random
import string
import threading
import time
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


ROOM_TTL_SECONDS = 15 * 60
ONLINE_TIMEOUT_SECONDS = 10.0

rooms: dict[str, dict[str, Any]] = {}
waiting_match: dict[str, Any] | None = None
state_lock = threading.RLock()

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")


class LobbyRequest(BaseModel):
    user_id: str


class JoinRequest(BaseModel):
    user_id: str
    room_id: str


class RoomRequest(BaseModel):
    user_id: str


class MoveRequest(BaseModel):
    user_id: str
    move: str


def cleanup_rooms() -> None:
    now = time.time()
    expired_ids = [
        room_id
        for room_id, room in rooms.items()
        if now - room["created_at"] > ROOM_TTL_SECONDS
    ]
    for room_id in expired_ids:
        rooms.pop(room_id, None)


def make_room_id() -> str:
    while True:
        room_id = "SC-" + "".join(
            random.choice(string.ascii_uppercase + string.digits) for _ in range(3)
        )
        if room_id not in rooms:
            return room_id


def make_room(host_id: str) -> dict[str, Any]:
    room_id = make_room_id()
    room = {
        "room_id": room_id,
        "status": "waiting",
        "created_at": time.time(),
        "p1": host_id,
        "p2": None,
        "last_seen": {host_id: time.time()},
        "left": {host_id: False},
        "scores": {host_id: 0},
        "current_round": 1,
        "pending_moves": {},
        "rounds_history": {},
    }
    rooms[room_id] = room
    return room


def is_participant(room: dict[str, Any], user_id: str) -> bool:
    return user_id == room["p1"] or user_id == room["p2"]


def personalized_state(room: dict[str, Any], user_id: str) -> dict[str, Any]:
    if not is_participant(room, user_id):
        raise HTTPException(status_code=403, detail="User is not a participant in this room")

    room["last_seen"][user_id] = time.time()
    opponent_id = room["p2"] if user_id == room["p1"] else room["p1"]

    opponent_online = False
    if opponent_id:
        opponent_online = (
            not room["left"].get(opponent_id, False)
            and time.time() - room["last_seen"].get(opponent_id, 0)
            <= ONLINE_TIMEOUT_SECONDS
        )

    pending = room["pending_moves"]
    return {
        "room_id": room["room_id"],
        "status": room["status"],
        "p1": room["p1"],
        "p2": room["p2"],
        "opponent_id": opponent_id,
        "opponent_online": opponent_online,
        "scores": room["scores"],
        "current_round": room["current_round"],
        "my_locked": user_id in pending,
        "opponent_locked": bool(opponent_id and opponent_id in pending),
        "rounds_history": room["rounds_history"],
        "left": room["left"],
    }


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse("static/index.html")


@app.post("/api/lobby/create")
def create_lobby(request: LobbyRequest) -> dict[str, str]:
    with state_lock:
        cleanup_rooms()
        room = make_room(request.user_id)
    return {"room_id": room["room_id"]}


@app.post("/api/lobby/join")
def join_lobby(request: JoinRequest) -> dict[str, Any]:
    with state_lock:
        cleanup_rooms()
        room = rooms.get(request.room_id.upper())
        if not room:
            raise HTTPException(status_code=404, detail="Room not found")
        if room["p1"] == request.user_id:
            return personalized_state(room, request.user_id)
        if room["p2"] == request.user_id:
            return personalized_state(room, request.user_id)
        if room["p2"] is not None:
            raise HTTPException(status_code=400, detail="Room is already full")
        if room["status"] != "waiting":
            raise HTTPException(status_code=400, detail="Room is no longer available")

        room["p2"] = request.user_id
        room["last_seen"][request.user_id] = time.time()
        room["left"][request.user_id] = False
        room["scores"][request.user_id] = 0
        room["status"] = "playing"
        return personalized_state(room, request.user_id)


@app.post("/api/lobby/random")
def random_lobby(request: LobbyRequest) -> dict[str, str]:
    global waiting_match
    with state_lock:
        cleanup_rooms()
        now = time.time()

        if (
            waiting_match
            and now - waiting_match["last_seen"] <= 10.0
            and waiting_match["host_id"] != request.user_id
        ):
            room = rooms.get(waiting_match["room_id"])
            if room and room["status"] == "waiting" and room["p2"] is None:
                room["p2"] = request.user_id
                room["last_seen"][request.user_id] = time.time()
                room["left"][request.user_id] = False
                room["scores"][request.user_id] = 0
                room["status"] = "playing"
                waiting_match = None
                return {"room_id": room["room_id"], "status": "playing"}

        room = make_room(request.user_id)
        waiting_match = {
            "room_id": room["room_id"],
            "host_id": request.user_id,
            "last_seen": time.time(),
        }
        return {"room_id": room["room_id"], "status": "waiting"}


@app.get("/api/room/{room_id}")
def get_room(room_id: str, user_id: str) -> dict[str, Any]:
    global waiting_match
    with state_lock:
        cleanup_rooms()
        room = rooms.get(room_id.upper())
        if not room:
            raise HTTPException(status_code=404, detail="Room not found")

        if waiting_match and waiting_match["room_id"] == room["room_id"]:
            waiting_match["last_seen"] = time.time()
        return personalized_state(room, user_id)


@app.post("/api/room/{room_id}/move")
def submit_move(room_id: str, request: MoveRequest) -> dict[str, Any]:
    with state_lock:
        room = rooms.get(room_id.upper())
        if not room:
            raise HTTPException(status_code=404, detail="Room not found")
        if not is_participant(room, request.user_id):
            raise HTTPException(status_code=403, detail="User is not a participant in this room")
        if request.move not in {"rock", "paper", "scissors"}:
            raise HTTPException(status_code=400, detail="Invalid move")
        if room["status"] == "finished" or room["current_round"] > 5:
            raise HTTPException(status_code=400, detail="Match has already finished")

        if room["p2"] is None:
            raise HTTPException(status_code=400, detail="Waiting for an opponent")

        room["left"][request.user_id] = False
        room["last_seen"][request.user_id] = time.time()
        room["pending_moves"][request.user_id] = request.move

        if len(room["pending_moves"]) == 2:
            p1_move = room["pending_moves"][room["p1"]]
            p2_move = room["pending_moves"][room["p2"]]

            if p1_move == p2_move:
                winner = "tie"
            elif (
                p1_move == "rock"
                and p2_move == "scissors"
                or p1_move == "paper"
                and p2_move == "rock"
                or p1_move == "scissors"
                and p2_move == "paper"
            ):
                winner = room["p1"]
                room["scores"][room["p1"]] += 1
            else:
                winner = room["p2"]
                room["scores"][room["p2"]] += 1

            round_number = room["current_round"]
            room["rounds_history"][round_number] = {
                "p1_move": p1_move,
                "p2_move": p2_move,
                "winner": winner,
            }
            room["pending_moves"].clear()
            room["current_round"] += 1
            if round_number == 5:
                room["status"] = "finished"

        return personalized_state(room, request.user_id)


@app.post("/api/room/{room_id}/leave")
def leave_room(room_id: str, request: RoomRequest) -> dict[str, bool]:
    global waiting_match
    with state_lock:
        room = rooms.get(room_id.upper())
        if room and is_participant(room, request.user_id):
            room["left"][request.user_id] = True

        if waiting_match and waiting_match["host_id"] == request.user_id:
            waiting_match = None

    return {"ok": True}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
