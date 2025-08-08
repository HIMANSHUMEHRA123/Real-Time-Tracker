const express = require("express");
const app = express();

const http = require("http");
const path = require("path");
const socketio = require("socket.io");

const server = http.createServer(app);
const io = socketio(server);

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public")));

const activeUsers = new Set();
io.on("connection", function (socket) {
  activeUsers.add(socket.id);
  io.emit("active-users", Array.from(activeUsers));

  // Broadcast the updated user count when a user connects
  io.emit("user-count", io.engine.clientsCount);

  socket.on("send-location", function (data) {
    io.emit("receive-location", { id: socket.id, ...data });
  });
  socket.on("disconnect", function () {
    socket.broadcast.emit("user-disconnect", socket.id);
    // Broadcast the updated user count when a user disconnects
    io.emit("user-count", io.engine.clientsCount);
  });
});
app.get("/", (req, res) => {
  res.render("index");
});
server.listen(3000);
