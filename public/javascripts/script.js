// ===== INITIALIZE SOCKET & VARIABLES =====
const socket = io();
let isTracking = true;
let lastLocationSendTime = 0;
const MIN_UPDATE_INTERVAL = 2000; // 2 seconds

// ===== ROUTE MANAGEMENT VARIABLES =====
let currentUserLocation = null;
let currentRoute = null;
let routePolyline = null;
const routes = {};

// ===== GET HTML ELEMENTS =====
const trackingToggle = document.getElementById("tracking-toggle");
const trackingStatus = document.getElementById("tracking-status");
const fromLocationInput = document.getElementById("from-location");
const toLocationInput = document.getElementById("to-location");
const setDestinationBtn = document.getElementById("set-destination-btn");
const clearRouteBtn = document.getElementById("clear-route-btn");
const routeDetails = document.getElementById("route-details");
const routeDistance = document.getElementById("route-distance");
const routeDuration = document.getElementById("route-duration");

// ===== CONNECTION HANDLERS =====
socket.on("connect", () => {
  console.log("✅ Connected to server");
  updateConnectionStatus(true);
  showInfo("Connected to server");
});

socket.on("disconnect", (reason) => {
  console.warn("❌ Disconnected:", reason);
  updateConnectionStatus(false);
  showInfo("Disconnected from server");
});

socket.on("connect_error", (error) => {
  console.error("Connection error:", error);
  updateConnectionStatus(false);
  showInfo("Connection error. Retrying...");
});

// ===== CONNECTION STATUS UI =====
function updateConnectionStatus(connected) {
  const indicator = document.getElementById("status-indicator");
  const status = document.getElementById("connection-status");

  if (connected) {
    indicator?.classList.add("connected");
    status && (status.textContent = "Connected");
  } else {
    indicator?.classList.remove("connected");
    status && (status.textContent = "Disconnected");
  }
}

// ===== INFO MESSAGE =====
function showInfo(message) {
  const infoText = document.getElementById("info-text");
  if (infoText) {
    infoText.textContent = message;
    console.log(`ℹ️ ${message}`);
  }
}

// ===== TRACKING TOGGLE =====
if (trackingToggle) {
  trackingToggle.addEventListener("change", function () {
    isTracking = this.checked;
    updateTrackingStatus();

    if (isTracking) {
      showInfo("Tracking enabled");
    } else {
      showInfo("Tracking disabled");
    }
  });
}

function updateTrackingStatus() {
  if (trackingStatus) {
    trackingStatus.textContent = isTracking ? "Tracking: ON" : "Tracking: OFF";
    trackingStatus.style.color = isTracking ? "#2ed573" : "#ff4757";
  }
}

// ===== GEOLOCATION SETUP =====
if (navigator.geolocation) {
  navigator.geolocation.watchPosition(
    (position) => {
      const now = Date.now();

      // Check if tracking is enabled
      if (!isTracking) {
        return;
      }

      // Only send if enough time has passed (rate limit)
      if (now - lastLocationSendTime < MIN_UPDATE_INTERVAL) {
        return;
      }

      lastLocationSendTime = now;
      const { latitude, longitude } = position.coords;

      // Store current user location
      currentUserLocation = { latitude, longitude };

      // Update FROM field
      updateFromLocation(latitude, longitude);

      // Send to server
      socket.emit("send-location", { latitude, longitude });
      console.log(`📍 Location sent: ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
    },
    (error) => {
      console.error("Geo ❌", error.code, error.message);
      showInfo(`Geolocation error: ${error.message}`);
      alert(`Geolocation error (${error.code}): ${error.message}`);
    },
    {
      enableHighAccuracy: true,
      timeout: 5000,
      maximumAge: 0,
    }
  );
} else {
  showInfo("Geolocation not supported");
  alert("Your browser doesn't support geolocation");
}

// ===== MAP SETUP =====
const map = L.map("map").setView([28.7041, 77.1025], 13); // Default to Delhi
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: "&copy; OpenStreetMap contributors",
  maxZoom: 19,
}).addTo(map);

const markers = {};

// ===== LOCATION UPDATE HANDLER =====
socket.on("receive-location", (data) => {
  const { id, latitude, longitude } = data;

  // Update map view only if it's the current user
  if (id === socket.id) {
    currentUserLocation = { latitude, longitude };
    updateFromLocation(latitude, longitude);
    map.setView([latitude, longitude], 16);
  }

  // Update or create marker
  if (markers[id]) {
    markers[id].setLatLng([latitude, longitude]);
  } else {
    const customIcon = L.divIcon({
      className: "custom-marker",
      html: `<i class="fas fa-map-marker-alt" style="color: #FF5733; font-size: 32px;"></i>`,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
    });

    markers[id] = L.marker([latitude, longitude], { icon: customIcon })
      .addTo(map)
      .bindTooltip(`User: ${id.substring(0, 4)}`, {
        permanent: true,
        direction: "top",
        className: "user-tooltip",
      });
  }
});

// ===== USER DISCONNECT HANDLER =====
socket.on("user-disconnect", (id) => {
  if (markers[id]) {
    map.removeLayer(markers[id]);
    delete markers[id];
  }
  console.log(`User ${id.substring(0, 4)} disconnected`);
});

// ===== USER COUNT HANDLER =====
socket.on("user-count", (count) => {
  const userCountSpan = document.querySelector("#user-count span");
  if (userCountSpan) {
    userCountSpan.textContent = count;
  }
  console.log(`Active users: ${count}`);
});

// ===== ACTIVE USERS LIST HANDLER =====
socket.on("active-users", (users) => {
  const userList = document.getElementById("user-list");
  userList.innerHTML = "";

  if (users.length === 0) {
    userList.innerHTML = '<li style="opacity: 0.6;">No active users</li>';
    return;
  }

  users.forEach((id) => {
    const listItem = document.createElement("li");
    const isCurrentUser = id === socket.id;
    const userName = isCurrentUser
      ? `${id.substring(0, 4)} (You)`
      : id.substring(0, 4);

    listItem.textContent = userName;

    if (isCurrentUser) {
      listItem.style.background = "rgba(255, 255, 255, 0.3)";
      listItem.style.fontWeight = "bold";
    }

    listItem.onclick = () => {
      if (markers[id]) {
        map.setView(markers[id].getLatLng(), 16);
      }
    };

    userList.appendChild(listItem);
  });
});

// ===== LOCATION ERROR HANDLER =====
socket.on("location-error", (error) => {
  console.error("Location Error:", error.message);
  showInfo("Error: " + error.message);
});

// ===== UPDATE FROM LOCATION INPUT =====
function updateFromLocation(latitude, longitude) {
  if (fromLocationInput) {
    fromLocationInput.value = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
  }
}

// ===== PARSE COORDINATES =====
function parseCoordinates(input) {
  // Format: "28.7041, 77.1025" or "28.7041,77.1025"
  const parts = input.split(",").map((p) => p.trim());

  if (parts.length !== 2) return null;

  const lat = parseFloat(parts[0]);
  const lon = parseFloat(parts[1]);

  if (isNaN(lat) || isNaN(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  return { latitude: lat, longitude: lon };
}

// ===== SET ROUTE =====
function setRoute(routeData) {
  console.log("📍 Setting route:", routeData);
  socket.emit("set-route", routeData);
}

// ===== CLEAR ROUTE =====
function clearRoute() {
  console.log("🧹 Clearing route");
  currentRoute = null;
  toLocationInput.value = "";
  routeDetails.style.display = "none";

  // Remove polyline from map
  if (routePolyline) {
    map.removeLayer(routePolyline);
    routePolyline = null;
  }

  showInfo("Route cleared");
}

// ===== SET DESTINATION BUTTON CLICK =====
if (setDestinationBtn) {
  setDestinationBtn.addEventListener("click", function () {
    console.log("🔘 Set button clicked");

    const toLocation = toLocationInput.value.trim();

    if (!toLocation) {
      alert("Please enter a destination");
      showInfo("Please enter destination");
      return;
    }

    if (!currentUserLocation) {
      alert("Waiting for your location...");
      showInfo("Waiting for your location");
      return;
    }

    // Try to parse as coordinates
    const coords = parseCoordinates(toLocation);
    if (coords) {
      setRoute({
        from: {
          latitude: currentUserLocation.latitude,
          longitude: currentUserLocation.longitude,
          label: "My Location"
        },
        to: {
          latitude: coords.latitude,
          longitude: coords.longitude,
          label: toLocation
        }
      });
    } else {
      alert("Invalid format. Use: 28.7041,77.1025");
      showInfo("Invalid format. Use: 28.7041,77.1025");
    }
  });
}

// ===== CLEAR ROUTE BUTTON CLICK =====
if (clearRouteBtn) {
  clearRouteBtn.addEventListener("click", function () {
    console.log("🔘 Clear button clicked");
    clearRoute();
  });
}

// ===== RECEIVE ROUTE FROM SERVER =====
socket.on("receive-route", (data) => {
  try {
    console.log("📍 Route received from server:", data);
    const { userId, from, to, distance, duration, routePoints } = data;

    // Store all routes
    routes[userId] = { from, to, distance, duration, routePoints };

    // If this is current user's route, display it
    if (userId === socket.id) {
      currentRoute = data;
      displayRoute(userId, from, to, distance, duration, routePoints);
    }
  } catch (error) {
    console.error("❌ Error receiving route:", error);
  }
});

// ===== DISPLAY ROUTE ON MAP =====
function displayRoute(userId, from, to, distance, duration, routePoints) {
  console.log("🗺️ Displaying route on map");

  // Remove old polyline
  if (routePolyline) {
    map.removeLayer(routePolyline);
  }

  // Draw route polyline
  const latlngs = routePoints.map((point) => [point[0], point[1]]);
  routePolyline = L.polyline(latlngs, {
    color: "#FF6B6B",
    weight: 4,
    opacity: 0.7,
    dashArray: "5, 5"
  }).addTo(map);

  // Add From marker
  const fromIcon = L.divIcon({
    className: "custom-marker marker-from",
    html: `<i class="fas fa-play-circle" style="color: #4CAF50; font-size: 32px;"></i>`,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });

  L.marker([from.latitude, from.longitude], { icon: fromIcon })
    .addTo(map)
    .bindTooltip(from.label, {
      permanent: true,
      direction: "top",
      className: "marker-label"
    });

  // Add To marker
  const toIcon = L.divIcon({
    className: "custom-marker marker-to",
    html: `<i class="fas fa-map-pin" style="color: #FF6B6B; font-size: 32px;"></i>`,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });

  L.marker([to.latitude, to.longitude], { icon: toIcon })
    .addTo(map)
    .bindTooltip(to.label, {
      permanent: true,
      direction: "top",
      className: "marker-label"
    });

  // Update route details
  if (routeDistance) {
    routeDistance.textContent = `${distance} km`;
  }
  if (routeDuration) {
    routeDuration.textContent = `${duration} mins`;
  }
  routeDetails.style.display = "block";

  // Center map on route
  const bounds = L.latLngBounds(latlngs);
  map.fitBounds(bounds, { padding: [50, 50] });

  showInfo(`Route set: ${distance}km in ${duration}mins`);
}

// ===== ROUTE ERROR HANDLER =====
socket.on("route-error", (error) => {
  console.error("❌ Route Error:", error.message);
  showInfo("Error: " + error.message);
  alert("Route Error: " + error.message);
});

// ===== INITIALIZATION COMPLETE =====
console.log("✅ Real-Time Tracker with Routing loaded successfully");
updateTrackingStatus();