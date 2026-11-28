#!/bin/bash
set -e
cd "$(dirname "$0")/client"
REACT_APP_SERVER_URL="${REACT_APP_SERVER_URL-}" npm start
