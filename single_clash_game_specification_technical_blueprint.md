# Single Clash — Game Specification & Technical Blueprint (Copilot Ready)

## 1. Project Overview & Tech Stack

* **Game Name:** Single Clash
* **Concept:** A clean, minimalist, real-time 2-player online Rock-Paper-Scissors web game. Two players connect from separate browser tabs or devices, receive automatic symbol-mixed User IDs, join via room code or random matchmaking, and compete across a strict 5-round match.
* **Zero-Database & Zero-Config Architecture:**
  * **Backend:** Python 3 + **FastAPI** (`main.py`) using **in-memory Python dictionaries** for all active rooms, player presence, and matchmaking state. No external database, no Firebase, and no `.env` config keys.
  * **Frontend:** Vanilla HTML5, CSS3, and ES6+ JavaScript (`static/index.html`, `static/style.css`, `static/script.js`) served directly by FastAPI.
  * **Real-Time Sync:** HTTP Polling every **5 seconds** (`5000 ms`).
  * **Graphics:** Crisp inline SVG illustrations for **Rock**, **Paper**, and **Scissors** (zero external image files).
  * **Zero-CLI Execution:** `main.py` includes `if __name__ == "__main__": uvicorn.run(app, host="127.0.0.1", port=8000)` so the server starts directly via an IDE "Run" button.

## 2. Directory Structure

```text
single-clash/
├── main.py              # FastAPI app, in-memory state, REST endpoints, static file server
└── static/
    ├── index.html       # Semantic UI: Lobby, Waiting Room, 5-Round Arena, Final Summary
    ├── style.css        # Clean minimalist light-mode design system & responsive cards
    └── script.js        # Session User ID, 5s polling engine, reveal sequence, SVG handlers
```

## 3. Core Rules & Game Mechanics

### A. Automatic User Identity (`sessionStorage`)
* When a user opens the website, `script.js` checks `sessionStorage.getItem("single_clash_uid")`.
* If absent, it generates a unique **6-character ID** mixing lowercase letters, digits (`0–9`), and symbols (`@`, `/`, `#`, `$`, `&`)—guaranteeing at least 1 symbol and 2 digits (e.g., `45@rst`, `7@/34`, `k9#m2$`).
* Stored in `sessionStorage` so refreshing the active tab preserves the player's identity, while opening a new tab generates a fresh User ID.

### B. Three-Mode Lobby (Strict 2-Player Cap)
The main screen displays the user's ID badge (`You: 45@rst`) and three matchmaking options:
1. **Create New Game:** Calls `POST /api/lobby/create`. Server auto-generates a unique 6-character uppercase Room ID (e.g., `SC-84K`), assigns the creator as `player1`, and shows a waiting screen with a one-click **Copy Room ID** button.
2. **Join Game:** User enters a Room ID and clicks **Join**. Calls `POST /api/lobby/join`. Server validates that the room exists, `player2` is empty, and `player1 != user_id`. Locks the room at 2 players max and starts Round 1.
3. **Play with Random User:** Calls `POST /api/lobby/random`.
   * Checks an in-memory `waiting_match` slot.
   * If a valid waiting player exists (`waiting_match["user_id"] != user_id` and `now - waiting_match["last_seen"] <= 10.0`), pairs both into the waiting player's room as `player2`, clears `waiting_match`, and starts Round 1 immediately.
   * Otherwise, creates a waiting room, stores it in `waiting_match`, and waits for the next random user.

### C. Gameplay & Match Structure
* **Strict 5-Round Match:** Every game consists of **5 total rounds** (`Round 1` through `Round 5`).
* **Untimed Turns (No Countdown Auto-Win):** There is **no round timer** and **no timeout forfeit**. Each round stays open until both players select a move.
* **Tie Handling:** If both players pick the same sign (e.g., Rock vs. Rock), both receive `0` points and the round still counts toward the 5-round total (ties are not replayed).
* **Winner Determination:** After Round 5 completes, the player with the higher score wins the match. If scores are equal (e.g., `2–2` or `1–1`), the match ends in a **Draw**.

### D. Blind Anti-Cheat Selection & Round Reveal Sync
* **Blind Lock-In:** When a player clicks **Rock**, **Paper**, or **Scissors**, `script.js` sends `POST /api/room/{room_id}/move`. Until both players have locked in their choices for the current round, the server hides the actual move string from the opponent and only returns `opponent_locked: true`.
* **Preventing Skipped Reveals on 5s Polling:**
  * The server stores every completed round in a `rounds_history` dictionary (`{ 1: { p1_move, p2_move, winner }, ... }`) and immediately increments `current_round` once both moves are submitted.
  * Each client tracks `displayed_round` locally (`1` to `5`). Whenever `rounds_history[displayed_round]` becomes available (either immediately in the `POST /move` response for the second player, or on the next 5-second poll for the first player), the client displays both players' SVG signs side-by-side with the round result banner for **3 seconds**, updates the scoreboard, and then increments `displayed_round` locally.

### E. 5-Second Polling, Online Status (10s Timeout) & "End Game" Button
* **Polling Interval:** Active rooms and waiting screens poll `GET /api/room/{room_id}?user_id={uid}` every **5 seconds** (`5000 ms`).
* **Opponent Online / Offline Indicator:**
  * Every `GET` poll and `POST` action updates `last_seen[user_id] = time.time()` on the server.
  * The server computes `opponent_online = (not opponent_left) and ((time.time() - last_seen[opponent_id]) <= 10.0)`.
  * Because polling occurs every 5 seconds, failing to poll **twice in a row (> 10 seconds)** automatically switches the opponent's status badge in the arena header from **Online** (green dot) to **Offline** (grey/red dot).
* **Always-Visible "End Game" Button:**
  * A persistent **End Game** button is displayed in the top header across all game screens (waiting room, active rounds 1–5, and post-match summary)—no conditional "Return to Lobby" prompt is used.
  * Clicking **End Game** stops the 5-second polling timer, sends `POST /api/room/{room_id}/leave` (which marks `left[user_id] = True` so the opponent immediately sees **Offline** on their next poll, and clears `waiting_match` if applicable), and returns the user to the main lobby screen.

## 4. Backend Specification (`main.py`)

### In-Memory Data Structures
```python
rooms: dict[str, dict] = {}
waiting_match: dict | None = None  # {"room_id": str, "host_id": str, "last_seen": float}
```

#### Room Object Schema
```python
{
    "room_id": "SC-84K",
    "status": "waiting",  # "waiting" | "playing" | "finished"
    "created_at": 1735000000.0,
    "p1": "45@rst",
    "p2": None,
    "last_seen": {"45@rst": 1735000000.0},
    "left": {"45@rst": False},
    "scores": {"45@rst": 0},
    "current_round": 1,
    "pending_moves": {},  # e.g., {"45@rst": "rock"} until both players pick
    "rounds_history": {}  # e.g., {1: {"p1_move": "rock", "p2_move": "scissors", "winner": "45@rst"}}
}
```
* **Memory Cleanup Helper:** Run a lightweight cleanup on lobby requests that deletes any room where `time.time() - room["created_at"] > 900` (15 minutes) so server RAM stays clean.

### REST API Endpoints

| Method & Path | Request Body / Query | Behavior & Response |
| :--- | :--- | :--- |
| `GET /` | — | Serves `static/index.html`. |
| `POST /api/lobby/create` | `{"user_id": "45@rst"}` | Generates unique 6-char `room_id`, creates room in `"waiting"` state, returns `{"room_id": "SC-84K"}`. |
| `POST /api/lobby/join` | `{"user_id": "7@/34", "room_id": "SC-84K"}` | Validates room exists, `p2 is None`, and `p1 != user_id`. Sets `p2`, initializes `scores[p2] = 0`, sets `status = "playing"`, returns full room state. Returns `400/404` with clear error message if full or invalid. |
| `POST /api/lobby/random` | `{"user_id": "45@rst"}` | Checks `waiting_match`. If active (`<= 10s` old) and different user, joins that room as `p2` and clears `waiting_match`. Else creates new room, sets `waiting_match`, returns `{"room_id": ..., "status": "waiting"}`. |
| `GET /api/room/{room_id}` | Query: `?user_id=45@rst` | Updates `last_seen[user_id] = time.time()` (and `waiting_match["last_seen"]` if waiting). Returns personalized room state: opponent ID, `opponent_online` bool (`<= 10s` and not left), `scores`, `current_round`, `my_locked` bool, `opponent_locked` bool, and `rounds_history`. |
| `POST /api/room/{room_id}/move` | `{"user_id": "45@rst", "move": "rock"}` | Validates `move in {"rock", "paper", "scissors"}` and `current_round <= 5`. Saves to `pending_moves[user_id]`. When `len(pending_moves) == 2`: evaluates winner, increments winner's score by `1` (or `0` on tie), writes entry to `rounds_history[current_round]`, clears `pending_moves`, and increments `current_round` (marking `status = "finished"` after Round 5). Returns updated personalized room state immediately. |
| `POST /api/room/{room_id}/leave` | `{"user_id": "45@rst"}` | Marks `left[user_id] = True`, clears `waiting_match` if hosted by `user_id`, and returns `{"ok": True}`. |

## 5. Frontend UI & Visual Specification (`static/`)

### Clean Minimalist Light-Mode Palette
* **Page Background:** `#FAFAFA`
* **Card Surface:** `#FFFFFF` with `1px solid #E5E7EB` border and `12px` border-radius
* **Primary Text & SVG Stroke:** `#111827`
* **Secondary / Muted Text:** `#6B7280`
* **Online Indicator:** `#10B981` (emerald dot + `"Online"` label)
* **Offline Indicator:** `#9CA3AF` / `#EF4444` (muted/red dot + `"Offline"` label)
* **Fonts:** `'Inter', system-ui, sans-serif` for UI; `'JetBrains Mono', monospace` for User IDs (`45@rst`) and Room IDs (`SC-84K`).

### Screen States & Layout
1. **Top Header Bar (Always Visible):**
   * Left: **Single Clash** title + user badge (`You: 45@rst`).
   * Right: Persistent **End Game** button (hidden only while on the main lobby screen; visible on waiting screen, active rounds 1–5, and final match summary).
2. **Lobby View:**
   * Centered minimalist card with **Create New Game** button, **Join Game** input + button (with inline error feedback for invalid/full rooms), and **Play with Random User** button.
3. **Waiting View:**
   * Displays auto-generated Room ID in large monospace text, a **Copy ID** button, and `"Waiting for opponent to join..."` status text while polling every 5 seconds.
4. **Game Arena View (Rounds 1–5):**
   * **Header Strip:** `Round X / 5` counter, live scoreboard (`You: 1 — Opponent: 2`), and opponent pill showing `Opponent: 7@/34` with live **Online / Offline** status badge.
   * **Status Prompt:** `"Choose your move"` → `"Locked in! Waiting for opponent..."` → `"Opponent locked in!"`
   * **Move Selection Grid:** Three square clickable cards with clean `88px x 88px` inline line-art SVGs (`stroke="#111827"`, `stroke-width="2"`):
     * **Rock** (faceted geometric stone / fist outline)
     * **Paper** (minimalist sheet with folded top-right corner)
     * **Scissors** (clean open shears / V-sign outline)
   * **Round Reveal Overlay / Stage:** Shows both players' chosen SVG signs side-by-side for 3 seconds with the round outcome (`You Won Round 2`, `Opponent Won Round 2`, or `Round 2 Tied`) before advancing to the next round.
5. **Final Match Summary View (After Round 5):**
   * Displays final match banner (`Victory!`, `Defeat`, or `Match Draw`), final 5-round score, a compact round-by-round history list, and the persistent **End Game** button to return to the main lobby.

## 6. Direct GitHub Copilot Prompt

Copy and paste the prompt below into GitHub Copilot Chat alongside this `.md` file to generate the complete codebase:

> *"Implement the **Single Clash** 2-player web game strictly following `single_clash_blueprint.md`. Generate `main.py` (Python FastAPI with in-memory dictionaries, zero database, 10-second `last_seen` offline detection, untimed 5-round match logic, and `uvicorn.run` entry point) along with `static/index.html`, `static/style.css`, and `static/script.js` (6-character symbol User ID in `sessionStorage`, 3-mode lobby, 5-second HTTP polling, clean minimalist light-mode UI with inline SVGs for Rock/Paper/Scissors, 3-second round reveal sync, live opponent Online/Offline indicator, and a persistent End Game button)."*