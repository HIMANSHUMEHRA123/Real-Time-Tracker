const socket = io();
// checks the geolocation is available on window or not
if (navigator.geolocation) {
  navigator.geolocation.watchPosition(
    (position) => {
      console.log("Geo ✅", position.coords);
      const { latitude, longitude } = position.coords;
      socket.emit("send-location", { latitude, longitude });
    },
    (error) => {
      console.error("Geo ❌", error.code, error.message);
      alert(`Geolocation error (${error.code}): ${error.message}`);
    },
    {
      enableHighAccuracy: true,
      timeout: 5000,
      maximumAge: 0,
    }
  );
} else {
  alert("Your browser doesn’t support geolocation");
}
const map = L.map("map").setView([0, 0], 16);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: "Himanshu mehra",
}).addTo(map);

const markers = {};

socket.on("user-count", (count) => {
  document.getElementById("user-count").innerText = `Active Users: ${count}`;
});

socket.on("receive-location", (data) => {
  const { id, latitude, longitude } = data;
  map.setView([latitude, longitude], 16);

  if (markers[id]) {
    markers[id].setLatLng([latitude, longitude]);
  } else {
    const customIcon = L.divIcon({
      className: "custom-marker",
      // Change the inner HTML for a different design
      html: `<i class="fas fa-map-marker-alt" style="color: #FF5733; font-size: 30px;"></i>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30], // Anchor the bottom of the icon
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
socket.on("user-disconnect", (id) => {
  if (markers[id]) {
    map.removeLayer(markers[id]);
    delete markers[id];
  }
});
socket.on("active-users", (users) => {
    const userList = document.getElementById("user-list");
    userList.innerHTML = '';
    users.forEach(id => {
        const listItem = document.createElement("li");
        listItem.textContent = `User: ${id.substring(0, 4)}`;
        listItem.onclick = () => {
            if (markers[id]) {
                map.setView(markers[id].getLatLng(), 16);
            }
        };
        userList.appendChild(listItem);
    });
});
console.log("working");
