const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);

function cleanName(value) {
  if (typeof value !== 'string') return '';
  const name = value.trim().slice(0, 96);
  return /^<.*>$|^redacted$/i.test(name) ? '' : name;
}

async function detectNetworkName() {
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await run('/usr/sbin/system_profiler', ['SPAirPortDataType', '-json'], { timeout: 2400 });
      const interfaces = JSON.parse(stdout).SPAirPortDataType?.flatMap(item => item.spairport_airport_interfaces || []) || [];
      const wireless = process.env.LAN_INTERFACE
        ? interfaces.filter(item => item._name === process.env.LAN_INTERFACE)
        : interfaces;
      const names = wireless.map(item => cleanName(item.spairport_current_network_information?._name)).filter(Boolean);
      return names.length === 1 ? names[0] : '';
    }
    if (process.platform === 'linux') {
      const { stdout } = await run('iwgetid', ['--raw'], { timeout: 1500 });
      return cleanName(stdout);
    }
  } catch {
    // The host may withhold SSID information or use a wired connection.
  }
  return '';
}

function networkNameProvider() {
  const configured = cleanName(process.env.LAN_NETWORK_NAME);
  let result;
  let expiresAt = 0;
  return async () => {
    if (configured) return configured;
    if (Date.now() >= expiresAt) {
      result = detectNetworkName();
      expiresAt = Date.now() + 30000;
    }
    return await result || 'Local network';
  };
}

module.exports = networkNameProvider;
