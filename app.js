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
  if (latitude === undefined || longitude === undefined) {
    return { valid: false, error: "Missing coordinates" };
  }

  let lat = parseFloat(latitude);
  let lon = parseFloat(longitude);

  if (isNaN(lat) || isNaN(lon)) {
    return { valid: false, error: "Coordinates must be numbers" };
  }

  if (lat < -90 || lat > 90) {
    return { valid: false, error: "Invalid latitude (must be -90 to 90)" };
  }

  if (lon < -180 || lon > 180) {
    return { valid: false, error: "Invalid longitude (must be -180 to 180)" };
  }

  // FIXED: Round to 6 decimals instead of rejecting
  lat = Math.round(lat * 1000000) / 1000000;
  lon = Math.round(lon * 1000000) / 1000000;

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

 
// ===== ROUTE CALCULATION FUNCTIONS =====
function calculateDistance(lat1, lon1, lat2, lon2) {
  // Haversine formula to calculate distance between two coordinates
  const R = 6371; // Earth's radius in kilometers
  
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c; // Distance in kilometers
  
  return Math.round(distance * 100) / 100; // Round to 2 decimals
}

function calculateDuration(distance) {
  // Estimate time: Average 40 km/h in city
  const avgSpeed = 40;
  const durationHours = distance / avgSpeed;
  const durationMinutes = Math.round(durationHours * 60);
  
  return durationMinutes;
}

function generateRoute(lat1, lon1, lat2, lon2) {
  // Create waypoints between from and to locations
  // Simple straight line with intermediate points
  const points = [];
  const steps = 50; // Number of points in route
  
  for (let i = 0; i <= steps; i++) {
    const fraction = i / steps;
    const lat = lat1 + (lat2 - lat1) * fraction;
    const lon = lon1 + (lon2 - lon1) * fraction;
    points.push([lat, lon]);
  }
  
  return points;
}

const activeUsers = new Set();

// ===== ROUTE STORAGE =====
const userRoutes = new Map();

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
    
    socket.on("set-route", function (data) {
  try {
    // ===== VALIDATE FROM LOCATION =====
    const fromValidation = validateCoordinates(
      data.from.latitude,
      data.from.longitude
    );

    if (!fromValidation.valid) {
      socket.emit("route-error", { message: "Invalid from location" });
      console.warn(`Invalid from location: ${fromValidation.error}`);
      return;
    }

    // ===== VALIDATE TO LOCATION =====
    const toValidation = validateCoordinates(
      data.to.latitude,
      data.to.longitude
    );

    if (!toValidation.valid) {
      socket.emit("route-error", { message: "Invalid to location" });
      console.warn(`Invalid to location: ${toValidation.error}`);
      return;
    }

    // ===== CALCULATE DISTANCE =====
    const distance = calculateDistance(
      fromValidation.latitude,
      fromValidation.longitude,
      toValidation.latitude,
      toValidation.longitude
    );

    // ===== CALCULATE DURATION =====
    const duration = calculateDuration(distance);

    // ===== GENERATE ROUTE POINTS =====
    const routePoints = generateRoute(
      fromValidation.latitude,
      fromValidation.longitude,
      toValidation.latitude,
      toValidation.longitude
    );

    // ===== CREATE ROUTE DATA OBJECT =====
    const routeData = {
      from: {
        latitude: fromValidation.latitude,
        longitude: fromValidation.longitude,
        label: data.from.label || "Starting Point"
      },
      to: {
        latitude: toValidation.latitude,
        longitude: toValidation.longitude,
        label: data.to.label || "Destination"
      },
      distance: distance,
      duration: duration,
      routePoints: routePoints
    };

    // ===== STORE ROUTE ON SERVER =====
    userRoutes.set(socket.id, routeData);

    // ===== BROADCAST ROUTE TO ALL CLIENTS =====
    io.emit("receive-route", {
      userId: socket.id,
      ...routeData
    });

    // ===== LOG FOR DEBUGGING =====
    console.log(
      `✅ Route set for ${socket.id.substring(0, 4)}: ${distance}km, ${duration}mins`
    );
  } catch (error) {
    console.error("❌ Error setting route:", error.message);
    socket.emit("route-error", {
      message: "Server error processing route"
    });
  }
});
    // USER DISCONNECT with error handling
  socket.on("disconnect", function () {
  try {
    activeUsers.delete(socket.id);
    userUpdateTimestamps.delete(socket.id);
    userRoutes.delete(socket.id); // ✅ ADD THIS LINE
    socket.broadcast.emit("user-disconnect", socket.id);
    io.emit("user-count", io.engine.clientsCount);
    console.log(`❌ User ${socket.id.substring(0, 4)} disconnected`);
  } catch (error) {
    console.error("Error in disconnect handler:", error.message);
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
