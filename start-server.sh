#!/bin/bash
echo "🌐 Starting LAN Chat Server..."
cd "$(dirname "$0")/server"
node index.js
