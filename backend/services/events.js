// open Server-Sent Events connections of logged in admins
const clients = new Set();

const HEARTBEAT_MS = 25000;

// keeps the response open until the admin disconnects, a ping comment every
// 25s stops proxies from closing an idle connection
function addClient(req, res) {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });
  res.flushHeaders();
  res.write(": connected\n\n");

  const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);

  clients.add(res);
  req.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

// sends one event to every connected admin
function broadcast(type, data) {
  const message = "event: " + type + "\ndata: " + JSON.stringify(data) + "\n\n";
  clients.forEach((res) => res.write(message));
}

// used on shutdown, open streams would keep the server from closing
function closeAll() {
  clients.forEach((res) => res.end());
  clients.clear();
}

module.exports = { addClient, broadcast, closeAll };
