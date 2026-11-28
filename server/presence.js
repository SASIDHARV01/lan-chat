// Tracks who is currently online, per socket, per network.
// Each socket stores its account, network, device address, and active room.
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

function devicesOnNetwork(networkId, currentAddress) {
  const devices = new Map();
  for (const [socketId, info] of onlineBySocket) {
    if (info.networkId !== networkId || !info.deviceAddress) continue;
    if (!devices.has(info.deviceAddress)) {
      devices.set(info.deviceAddress, {
        id: socketId,
        name: info.deviceName,
        current: info.deviceAddress === currentAddress,
        accounts: new Map()
      });
    }
    devices.get(info.deviceAddress).accounts.set(info.userId, info.name);
  }
  return [...devices.values()].map(device => ({ ...device, accounts: [...device.accounts.values()] }));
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

module.exports = { onlineBySocket, setOnline, removeSocket, usersOnNetwork, devicesOnNetwork, usersInRoom, isUserOnline };
