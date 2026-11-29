# Single Clash

Single Clash is a minimalist, two-player online Rock-Paper-Scissors game. Create a private room and invite someone with its room code, or use random matchmaking. Each match lasts five rounds.

The project uses a small FastAPI backend and a vanilla HTML, CSS, and JavaScript frontend. It requires no database or external image assets.

## Features

- **Three ways to play:** create a room, join by room code, or find a random opponent.
- **Five-round matches:** each round is untimed; ties count as a round and award no points.
- **Blind move selection:** choices stay hidden until both players have locked in.
- **Round-by-round reveal:** see both moves and the result after each round.
- **Live room updates:** clients poll the server every five seconds.
- **Presence indicator:** players are shown as offline after ten seconds without an update, or after leaving.
- **Automatic player IDs:** a six-character ID is stored in `sessionStorage` for the current browser tab.
- **Responsive interface:** inline SVG move icons, animated background shapes, score feedback, and a confetti celebration for a match win.
- **In-memory server state:** rooms and matches are kept in Python memory; no database setup is needed.

## Tech Stack

- Python 3.10+
- FastAPI
- Uvicorn
- Vanilla HTML5, CSS3, and JavaScript
- Inline SVG for Rock, Paper, and Scissors artwork

## Project Structure

```text
SingleClash/
├── main.py
├── requirements.txt
├── README.md
├── single_clash_game_specification_technical_blueprint.md
└── static/
    ├── index.html
    ├── script.js
    └── style.css
```

## Run Locally

1. Install Python 3.10 or newer.
2. From the project directory, create and activate a virtual environment (recommended):

   **Windows PowerShell**

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

   **macOS / Linux**

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

3. Install dependencies:

   ```bash
   python -m pip install -r requirements.txt
   ```

4. Start the server from the project directory:

   ```bash
   python main.py
   ```

5. Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. Open a second fresh browser tab to test a two-player match locally. Connecting from another device requires changing the server's default localhost-only binding.

The app also provides FastAPI's interactive API documentation at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

## How to Play

1. Choose **Create New Game** and share the displayed room code, or choose **Play with Random User**.
2. The other player joins with the room code or enters random matchmaking.
3. Both players choose Rock, Paper, or Scissors. A choice is locked until the other player chooses.
4. The round reveal shows both moves and the result. The next round begins after the reveal.
5. After five rounds, the match summary shows the final score and round history. Use **End Game** to return to the lobby.

### Scoring

- Rock beats Scissors.
- Scissors beats Paper.
- Paper beats Rock.
- A winning round earns one point.
- A tied round earns no points but still counts toward the five-round match.
- The player with the higher score after round five wins; equal scores are a draw.

## How It Works

- `main.py` serves the frontend and implements the JSON API.
- Room, player-presence, pending-move, score, and round-history data live in Python dictionaries protected by a thread lock.
- `static/script.js` generates and stores the tab's player ID, sends game actions, polls room state, and renders reveals and match summaries.
- `static/style.css` provides the responsive light interface, ambient background motion, and reduced-motion support.
- `static/index.html` contains the lobby, waiting room, arena, and summary screens.

## API Overview

All API requests and responses use JSON except for the room polling query parameters.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/lobby/create` | Create a room. Body: `{"user_id":"player-id"}` |
| `POST` | `/api/lobby/join` | Join a room. Body: `{"user_id":"player-id","room_id":"SC-ABC"}` |
| `POST` | `/api/lobby/random` | Enter random matchmaking. Body: `{"user_id":"player-id"}` |
| `GET` | `/api/room/{room_id}?user_id={player_id}` | Poll room, opponent, score, and round state |
| `POST` | `/api/room/{room_id}/move` | Submit a move. Body: `{"user_id":"player-id","move":"rock"}` |
| `POST` | `/api/room/{room_id}/leave` | Mark the player as having left. Body: `{"user_id":"player-id"}` |

Valid moves are `rock`, `paper`, and `scissors`. Room IDs use the format `SC-XXX`.

## Deployment Notes

The current entry point binds to `127.0.0.1:8000`, so this version is configured for local use. Hosting it publicly requires configuring the server to bind to the hosting provider's network interface and assigned port.

GitHub Pages can host static files only; it cannot run this FastAPI backend. To host the complete game, deploy the Python backend to a Python-capable service (for example, Render) and configure the frontend to call that backend.

## Limitations

- **No persistence:** all rooms and matches are lost when the Python process restarts.
- **Single-process state:** in-memory rooms are not shared across multiple server workers or instances.
- **No account authentication:** the generated player ID identifies a tab but is not a secure login.
- **Local-only by default:** the current server entry point is not configured for public hosting.
- Rooms are eligible for cleanup after 15 minutes.

For the original detailed specification, see [single_clash_game_specification_technical_blueprint.md](single_clash_game_specification_technical_blueprint.md).
