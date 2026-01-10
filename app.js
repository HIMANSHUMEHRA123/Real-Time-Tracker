const express = require("express");
const app = express();

const http = require("http");
const path = require("path");
const socketio = require("socket.io");

const server = http.createServer(app);
const io = socketio(server);

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public")));

// ===== VALIDATION FUNCTION =====
function validateCoordinates(latitude, longitude) {
  // Check if values exist
  if (latitude === undefined || longitude === undefined) {
    return { valid: false, error: "Missing coordinates" };
  }

  // Convert to numbers
  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);

  // Check if conversion successful
  if (isNaN(lat) || isNaN(lon)) {
    return { valid: false, error: "Coordinates must be numbers" };
  }

  // Validate latitude range (-90 to 90)
  if (lat < -90 || lat > 90) {
    return { valid: false, error: "Invalid latitude (must be -90 to 90)" };
  }

  // Validate longitude range (-180 to 180)
  if (lon < -180 || lon > 180) {
    return { valid: false, error: "Invalid longitude (must be -180 to 180)" };
  }

  // Check for precision (prevent overly precise data)
  const latDecimal = lat.toString().split('.')[1]?.length || 0;
  const lonDecimal = lon.toString().split('.')[1]?.length || 0;
  
  if (latDecimal > 6 || lonDecimal > 6) {
    return { valid: false, error: "Coordinates too precise (max 6 decimals)" };
  }

  return { valid: true, latitude: lat, longitude: lon };
}

// ===== RATE LIMITING CONFIGURATION =====
const userUpdateTimestamps = new Map();

const RATE_LIMIT_CONFIG = {
  MAX_UPDATES_PER_SECOND: 0.5, // Allow 1 update per 2 seconds
  TIME_WINDOW_MS: 2000, // 2 second window
};

function isRateLimited(socketId) {
  const now = Date.now();
  const lastUpdateTime = userUpdateTimestamps.get(socketId);

  // If no previous update, allow it
  if (!lastUpdateTime) {
    userUpdateTimestamps.set(socketId, now);
    return false;
  }

  // Calculate time since last update (in milliseconds)
  const timeSinceLastUpdate = now - lastUpdateTime;

  // If less time than required, rate limit
  if (timeSinceLastUpdate < RATE_LIMIT_CONFIG.TIME_WINDOW_MS) {
    return true; // Rate limited
  }

  // Update timestamp and allow
  userUpdateTimestamps.set(socketId, now);
  return false;
}
const activeUsers = new Set();
// ===== SOCKET.IO CONNECTION HANDLER =====
io.on("connection", function (socket) {
  try {
    console.log(`✅ User connected: ${socket.id.substring(0, 4)}`);
    activeUsers.add(socket.id);
    io.emit("active-users", Array.from(activeUsers));
    io.emit("user-count", io.engine.clientsCount);

    // SEND LOCATION with full error handling
    socket.on("send-location", function (data) {
      try {
        // Check if rate limited
        if (isRateLimited(socket.id)) {
          socket.emit("location-error", {
            message: "Updates too frequent. Wait before next update.",
          });
          return;
        }

        // Validate coordinates
        const validation = validateCoordinates(
          data.latitude,
          data.longitude
        );

        if (!validation.valid) {
          socket.emit("location-error", { message: validation.error });
          return;
        }

        // Broadcast to all clients
        io.emit("receive-location", {
          id: socket.id,
          latitude: validation.latitude,
          longitude: validation.longitude,
        });

        console.log(`📍 Location from ${socket.id.substring(0, 4)}`);
      } catch (error) {
        console.error("❌ Error in send-location:", error.message);
        socket.emit("location-error", {
          message: "Server error processing location",
        });
      }
    });

    // USER DISCONNECT with error handling
    socket.on("disconnect", function () {
      try {
        activeUsers.delete(socket.id);
        userUpdateTimestamps.delete(socket.id);
        socket.broadcast.emit("user-disconnect", socket.id);
        io.emit("user-count", io.engine.clientsCount);
        console.log(`❌ User ${socket.id.substring(0, 4)} disconnected`);
      } catch (error) {
        console.error("❌ Error in disconnect handler:", error.message);
      }
    });

    // Socket error handler
    socket.on("error", (error) => {
      console.error(`❌ Socket error for ${socket.id.substring(0, 4)}:`, error);
    });
  } catch (error) {
    console.error("❌ Error in socket connection:", error.message);
  }
});
// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  console.error("❌ Uncaught Exception:", error);
  // In production, send to error tracking service (Sentry, etc.)
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("❌ Unhandled Rejection at:", promise, "reason:", reason);
  // In production, send to error tracking service
});

// Express route error handling
app.get("/", (req, res) => {
  try {
    res.render("index");
  } catch (error) {
    console.error("❌ Error rendering index:", error);
    res.status(500).send("Server error loading page");
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Global error handler (last middleware)
app.use((error, req, res, next) => {
  console.error("❌ Express error:", error);
  res.status(error.status || 500).json({
    error: "Internal Server Error",
    message: process.env.NODE_ENV === "development" ? error.message : undefined,
  });
});
server.listen(3000);
