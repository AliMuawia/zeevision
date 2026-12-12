# Computer Vision Project

A full-stack web app that finds and counts everyday objects in an image using a pre-trained computer vision model. The model runs in the browser, and a small Node.js backend saves every scan (photo and results) so the history is still there after a refresh.

Built as a technical evaluation project (Assignment #2) for the Zee Links Software Development Internship.

## Features

- Upload an image by clicking or dragging and dropping
- Object detection with bracket-style boxes and labels drawn on the photo
- Count of each object type, with a minimum confidence slider
- Loading states: a spinner on the button and a scan line over the image
- Confetti celebration when detection finishes
- Dashboard with total scans, objects found, object types, average confidence, most detected objects and recent scans
- Scans are saved in a database and loaded again when the app opens
- Delete a single scan or clear the whole history
- Responsive layout (the sidebar becomes a bottom bar on mobile) and a clear message if the backend is not running

## Tech Stack

| Part | Technology |
|---|---|
| Frontend | React (Vite), plain CSS |
| Computer vision | TensorFlow.js with the pre-trained COCO-SSD model (runs in the browser) |
| Backend | Node.js with Express.js (REST API) |
| Database | SQLite (better-sqlite3) |
| Image upload | Multer (files stored in `backend/uploads`, only the path is stored in the database) |

## How It Works

1. When the app opens, the COCO-SSD model loads in the browser and the saved scans are fetched from the backend.
2. The user uploads an image and presses **Detect objects**.
3. The model returns each object's class, confidence score and bounding box. The app draws them on a canvas and summarizes the counts.
4. The photo and the detections are sent to the backend with `POST /api/scans`.
5. The backend saves the scan and all its detections in one database transaction and stores the photo in `uploads/`.
6. The dashboard is built from the saved scans, so it survives a page refresh.

Detection runs in the browser, so photos only leave the computer when a scan is saved to your own backend.

## Project Structure

```
.
├── backend
│   ├── server.js          Express API, SQLite database, photo upload
│   └── package.json
├── frontend
│   ├── src
│   │   ├── App.jsx        Dashboard, detector, model and API calls
│   │   ├── App.css        All styles
│   │   └── main.jsx
│   └── package.json
└── README.md
```

## How to Run

You need Node.js (version 18 or newer). Open two terminals.

### 1. Backend

```
cd backend
npm install
node server.js
```

The API runs on http://localhost:5000. The database file (`zeevision.db`) and the `uploads` folder are created automatically on first start.

### 2. Frontend

```
cd frontend
npm install
npm run dev
```

Open the link shown in the terminal (usually http://localhost:5173). The model downloads on first load, so an internet connection is needed once.

Keep the backend running while you use the app. If it is stopped, the dashboard shows a message telling you to start it.

### Use it from another device on the same network

Start the frontend with `npm run dev -- --host`, find the computer's IP with `ipconfig`, and open `http://<IP>:5173` on the other device. The frontend uses the same host name to reach the backend on port 5000.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Check that the server is running |
| POST | `/api/scans` | Save a scan (form-data: `name`, `detections` as JSON, `photo` file) |
| GET | `/api/scans` | List all scans with their detected objects |
| GET | `/api/scans/:id` | One scan with every detection and box position |
| GET | `/api/stats` | Totals, average confidence and the most detected objects |
| DELETE | `/api/scans/:id` | Delete one scan, its detections and its photo |
| DELETE | `/api/scans` | Delete all scans |

Example request:

```
curl -X POST http://localhost:5000/api/scans \
  -F "name=test.jpg" \
  -F 'detections=[{"label":"person","score":0.92,"bbox":[10,20,100,200]}]' \
  -F "photo=@photo.jpg"
```

Invalid data returns `400` (for example a missing name, a bad detection, or a photo over 5 MB). An unknown scan returns `404`.

## Database

| Table | Columns |
|---|---|
| `scans` | `id`, `name`, `photo_path`, `created_at` (set by the database) |
| `detections` | `id`, `scan_id`, `label`, `score`, `x`, `y`, `w`, `h` |

`detections.scan_id` points to `scans.id` with `ON DELETE CASCADE`, so deleting a scan removes its detections too. A scan and its detections are saved in a single transaction, so either everything is saved or nothing is.

## Limitations

- COCO-SSD recognizes 80 common object types (people, vehicles, laptops, bottles and so on). Other objects are not detected.
- Without GPU (WebGL) support in the browser, detection runs on the CPU and is slower.
- Images larger than 5 MB are rejected by the backend. The detection still shows, but the scan is not saved.
- There is no login, so anyone who can reach the backend can see and delete scans.

## Possible Next Steps

- User accounts and login
- Webcam or video detection
- Export scan history as CSV
- Automated sources (for example a camera) posting scans straight to the API

<!--
Screenshots: add images to a `screenshots` folder, then remove this comment and use:

![Dashboard](screenshots/dashboard.png)
![Detector](screenshots/detector.png)
-->
