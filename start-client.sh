#!/bin/bash
echo "🖥️  Starting LAN Chat Client (dev mode)..."
echo "   Make sure the server is running first!"
cd "$(dirname "$0")/client"
REACT_APP_SERVER_URL=http://localhost:3001 npm start
