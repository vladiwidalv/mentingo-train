#!/bin/bash

set -e  # Exit on error
set -u  # Exit on undefined variable
set -o pipefail  # Exit on pipe failure

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Determine the script's directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Cleanup function for rollback on failure
cleanup_on_error() {
    echo ""
    echo -e "${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${RED}✗ Setup failed!${NC}"
    echo -e "${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    echo "Existing project services and settings have been preserved."
    echo -e "${YELLOW}Please check the error message above and try again.${NC}"
    echo ""
}

trap cleanup_on_error ERR

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}          Mentingo Development Environment Setup           ${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# Detect OS
IS_WINDOWS=false
IS_MACOS=false
IS_LINUX=false

if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
    IS_WINDOWS=true
    echo -e "${YELLOW}Detected OS: Windows (Git Bash/MSYS)${NC}"
elif [[ "$OSTYPE" == "darwin"* ]]; then
    IS_MACOS=true
    echo -e "${YELLOW}Detected OS: macOS${NC}"
else
    IS_LINUX=true
    echo -e "${YELLOW}Detected OS: Linux${NC}"
fi
echo ""

# Prerequisites check
echo -e "${GREEN}[1/11]${NC} Checking prerequisites..."

# Check if .tool-versions exists
if [[ ! -f ".tool-versions" ]]; then
    echo -e "${RED}✗ .tool-versions file not found!${NC}"
    exit 1
fi

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo -e "${RED}✗ Docker is not running!${NC}"
    echo -e "  Please start Docker and try again."
    exit 1
fi

# Check if required commands exist
for cmd in node pnpm docker openssl caddy; do
    if ! command -v $cmd > /dev/null 2>&1; then
        echo -e "${RED}✗ $cmd is not installed!${NC}"
        exit 1
    fi
done

echo -e "  ${GREEN}✓${NC} All required tools are available"
echo ""

# Version verification
echo -e "${GREEN}[2/11]${NC} Verifying tool versions..."

# Read required versions from .tool-versions
REQUIRED_NODE_VERSION=$(grep "nodejs" .tool-versions | awk '{print $2}')
REQUIRED_PNPM_VERSION=$(grep "pnpm" .tool-versions | awk '{print $2}')

# Get current versions
CURRENT_NODE_VERSION=$(node --version | sed 's/v//')
CURRENT_PNPM_VERSION=$(pnpm --version)

# Function to compare versions (returns 0 if current >= required, 1 otherwise)
version_ge() {
    printf '%s\n%s' "$2" "$1" | sort -V -C
}

# Verify Node.js version
if ! version_ge "$CURRENT_NODE_VERSION" "$REQUIRED_NODE_VERSION"; then
    echo -e "${RED}✗ Node.js version too old!${NC}"
    echo -e "  Required: ${YELLOW}>= $REQUIRED_NODE_VERSION${NC}"
    echo -e "  Current:  ${YELLOW}$CURRENT_NODE_VERSION${NC}"
    echo ""
    exit 1
fi

# Verify pnpm version
if ! version_ge "$CURRENT_PNPM_VERSION" "$REQUIRED_PNPM_VERSION"; then
    echo -e "${RED}✗ pnpm version too old!${NC}"
    echo -e "  Required: ${YELLOW}>= $REQUIRED_PNPM_VERSION${NC}"
    echo -e "  Current:  ${YELLOW}$CURRENT_PNPM_VERSION${NC}"
    echo ""
    exit 1
fi

echo -e "  ${GREEN}✓${NC} Node.js version: $CURRENT_NODE_VERSION"
echo -e "  ${GREEN}✓${NC} pnpm version: $CURRENT_PNPM_VERSION"
echo ""

# Configure Caddy
echo -e "${GREEN}[3/11]${NC} Configuring Caddy (first-time setup)..."

# Detect platform and set data directory
if [ "$IS_MACOS" = true ]; then
    CADDY_DATA_DIR="$HOME/Library/Application Support/Caddy"
elif [ "$IS_WINDOWS" = true ]; then
    CADDY_DATA_DIR="$HOME/AppData/Roaming/Caddy"
else
    CADDY_DATA_DIR="$HOME/.local/share/caddy"
fi

# Function to check if Caddy is running successfully
check_caddy_running() {
    # On Windows, pgrep might not be available, use alternative
    if [ "$IS_WINDOWS" = true ]; then
        if tasklist 2>/dev/null | grep -i "caddy.exe" >/dev/null 2>&1; then
            return 0
        fi
    else
        if pgrep -x caddy >/dev/null 2>&1; then
            return 0
        fi
    fi

    # Fallback: check if port 443 or 80 is open
    # Use netstat on Windows, lsof on Unix
    if [ "$IS_WINDOWS" = true ]; then
        if netstat -ano 2>/dev/null | grep ":443.*LISTENING" >/dev/null 2>&1 || \
           netstat -ano 2>/dev/null | grep ":80.*LISTENING" >/dev/null 2>&1; then
            return 0
        fi
    else
        if command -v lsof >/dev/null 2>&1; then
            if lsof -i :443 -sTCP:LISTEN >/dev/null 2>&1 || lsof -i :80 -sTCP:LISTEN >/dev/null 2>&1; then
                return 0
            fi
        fi
    fi
    return 1
}

if [[ ! -d "$CADDY_DATA_DIR" ]] || [[ ! -d "$CADDY_DATA_DIR/certificates" ]]; then
    echo -e "  ${YELLOW}→${NC} Caddy needs to be configured for HTTPS development"
    echo -e "  ${YELLOW}→${NC} Starting Caddy to generate certificates..."
    echo ""
    
    # On Linux (not Windows or macOS), allow Caddy to bind to privileged ports
    if [ "$IS_LINUX" = true ] && [[ $(id -u) -ne 0 ]]; then
        echo -e "  ${YELLOW}→${NC} On Linux, giving Caddy permission to bind to port 443..."
        if ! sudo setcap 'cap_net_bind_service=+ep' "$(which caddy)" 2>/dev/null; then
            echo -e "  ${YELLOW}⚠${NC} Could not set capabilities. You may need to run Caddy with sudo."
        fi
    fi

    if check_caddy_running; then
        echo "Caddy or a web server is already running. Free ports 80/443 before setup." >&2
        exit 1
    fi

    # Only terminate this invocation's temporary server.
    (cd apps/reverse-proxy && exec caddy run) &
    CADDY_PID=$!
    stop_setup_caddy() {
        kill "$CADDY_PID" 2>/dev/null || true
        wait "$CADDY_PID" 2>/dev/null || true
    }
    trap stop_setup_caddy EXIT
    sleep 4
    if ! kill -0 "$CADDY_PID" 2>/dev/null; then
        echo "Caddy failed to start. Check its configuration and available ports." >&2
        exit 1
    fi
    stop_setup_caddy
    trap - EXIT

    echo ""
    echo -e "  ${GREEN}✓${NC} Caddy configured successfully"
else
    echo -e "  ${GREEN}✓${NC} Caddy already configured (skipping)"
fi
echo ""

#  Install dependencies
echo -e "${GREEN}[4/11]${NC} Installing dependencies with pnpm..."
if ! pnpm install --frozen-lockfile --prefer-offline > /dev/null 2>&1; then
    echo -e "${RED}✗ Failed to install dependencies${NC}"
    exit 1
fi
echo ""

echo -e "${GREEN}[5/11]${NC} Installing ffmpeg..."
if [ "$IS_MACOS" = true ]; then
    if ! command -v ffmpeg > /dev/null 2>&1; then
        echo "  → Installing ffmpeg via Homebrew..."
        if ! brew install ffmpeg; then
            echo -e "${RED}✗ Failed to install ffmpeg with Homebrew${NC}"
            exit 1
        fi
    else
        echo -e "  ${GREEN}✓${NC} ffmpeg already installed"
    fi
elif [ "$IS_LINUX" = true ]; then
    if ! command -v ffmpeg > /dev/null 2>&1; then
        echo "  → Installing ffmpeg via apt-get (sudo required)..."
        if ! (sudo apt-get update && sudo apt-get install -y ffmpeg); then
            echo -e "${RED}✗ Failed to install ffmpeg with apt-get${NC}"
            exit 1
        fi
    else
        echo -e "  ${GREEN}✓${NC} ffmpeg already installed"
    fi
elif [ "$IS_WINDOWS" = true ]; then
    if ! command -v ffmpeg > /dev/null 2>&1; then
        echo "  → Please install ffmpeg manually from https://ffmpeg.org/download.html"
        echo "    Add ffmpeg to your PATH and re-run this script."
        exit 1
    else
        echo -e "  ${GREEN}✓${NC} ffmpeg already installed"
    fi
fi
echo ""

#  Build workspace packages
echo -e "${GREEN}[6/11]${NC} Building workspace packages..."
if ! pnpm -w packages:build > /dev/null 2>&1; then
    echo -e "${RED}✗ Failed to build workspace packages${NC}"
    exit 1
fi
echo ""

#  Set up environment files
echo -e "${GREEN}[7/11]${NC} Setting up environment files..."

node scripts/setup-env.mjs
pnpm --filter=api exec tsx src/seed/preflight.ts

#  Start Docker containers
echo -e "${GREEN}[8/11]${NC} Starting Docker containers..."

echo "  → Starting containers using docker compose..."
if ! docker compose up -d > /dev/null 2>&1; then
    echo -e "${RED}✗ Failed to start Docker containers${NC}"
    exit 1
fi

# Wait for database to be ready with health check
echo "  → Waiting for database to be ready..."

MAX_RETRIES=30
RETRY_COUNT=0
DB_READY=false

while [ "$DB_READY" = false ] && [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    DB_HEALTH=$(docker compose ps project-db --format json | grep -o '"Health":"[^"]*"' | cut -d'"' -f4 || echo "starting")

    if [ "$DB_HEALTH" = "healthy" ]; then
        DB_READY=true
    else
        RETRY_COUNT=$((RETRY_COUNT + 1))
        echo "    Attempt $RETRY_COUNT/$MAX_RETRIES (status: $DB_HEALTH)..."
        sleep 1
    fi
done

if [ "$DB_READY" = false ]; then
    echo -e "${RED}✗ Database failed to start after $MAX_RETRIES attempts${NC}"
    exit 1
fi
echo ""

#  Run database migrations
echo -e "${GREEN}[9/11]${NC} Running database migrations..."
if ! pnpm db:migrate > /dev/null 2>&1; then
    echo -e "${RED}✗ Failed to run database migrations${NC}"
    exit 1
fi
echo ""

echo -e "${GREEN}[10/11]${NC} Initializing demo data only on first use..."
pnpm --filter=api run db:seed
echo ""

#  Verify setup
echo -e "${GREEN}[11/11]${NC} Verifying setup..."

# Check if critical services are running
CRITICAL_SERVICES=("project-db" "redis" "rustfs")
ALL_RUNNING=true

for service in "${CRITICAL_SERVICES[@]}"; do
    if docker compose ps "$service" --format json | grep -q '"State":"running"'; then
        echo -e "  ${GREEN}✓${NC} $service is running"
    else
        echo -e "  ${RED}✗${NC} $service is not running"
        ALL_RUNNING=false
    fi
done

if [ "$ALL_RUNNING" = false ]; then
    echo -e "${RED}✗ Some critical services are not running${NC}"
    exit 1
fi
echo ""

# Remove error trap since we succeeded
trap - ERR

echo "Setup completed. Run pnpm dev to start the development servers."
echo "For a new local database see the demo accounts in README.md. Existing accounts are unchanged."
