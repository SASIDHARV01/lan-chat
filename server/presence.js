// Tracks who is currently online, per socket, per network.
// socketId -> { userId, name, avatar, avatarColor, networkId, roomId }
const onlineBySocket = new Map();

function setOnline(socketId, info) {
  onlineBySocket.set(socketId, info);
}

function removeSocket(socketId) {
  onlineBySocket.delete(socketId);
}

function usersOnNetwork(networkId, excludeUserId) {
  const seen = new Map();
  for (const info of onlineBySocket.values()) {
    if (info.networkId !== networkId) continue;
    if (excludeUserId && info.userId === excludeUserId) continue;
    seen.set(info.userId, { userId: info.userId, name: info.name, avatar: info.avatar, avatarColor: info.avatarColor });
  }
  return [...seen.values()];
}

function usersInRoom(networkId, roomId) {
  const seen = new Map();
  for (const info of onlineBySocket.values()) {
    if (info.networkId === networkId && info.roomId === roomId) {
      seen.set(info.userId, { userId: info.userId, name: info.name, avatar: info.avatar, avatarColor: info.avatarColor });
    }
  }
  return [...seen.values()];
}

function isUserOnline(networkId, userId) {
  for (const info of onlineBySocket.values()) {
    if (info.networkId === networkId && info.userId === userId) return true;
  }
  return false;
}

module.exports = { onlineBySocket, setOnline, removeSocket, usersOnNetwork, usersInRoom, isUserOnline };
