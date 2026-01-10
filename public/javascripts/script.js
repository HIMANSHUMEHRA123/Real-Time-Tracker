// ===== INITIALIZE SOCKET & VARIABLES =====
const socket = io();
let isTracking = true;
let lastLocationSendTime = 0;
const MIN_UPDATE_INTERVAL = 2000; // 2 seconds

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
  }
}

// ===== TRACKING TOGGLE =====
const trackingToggle = document.getElementById("tracking-toggle");
const trackingStatus = document.getElementById("tracking-status");

trackingToggle.addEventListener("change", function () {
  isTracking = this.checked;
  updateTrackingStatus();

  if (isTracking) {
    showInfo("Tracking enabled");
  } else {
    showInfo("Tracking disabled");
  }
});

function updateTrackingStatus() {
  trackingStatus.textContent = isTracking ? "Tracking: ON" : "Tracking: OFF";
  trackingStatus.style.color = isTracking ? "#2ed573" : "#ff4757";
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

      socket.emit("send-location", { latitude, longitude });
      showInfo(
        `Location updated: ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
      );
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
});

// ===== USER COUNT HANDLER =====
socket.on("user-count", (count) => {
  const userCountSpan = document.querySelector("#user-count span");
  if (userCountSpan) {
    userCountSpan.textContent = count;
  }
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

// ===== ERROR HANDLER =====
socket.on("location-error", (error) => {
  console.error("Location Error:", error.message);
  showInfo("Error: " + error.message);
});

console.log("✅ Real-Time Tracker loaded successfully");
updateTrackingStatus();