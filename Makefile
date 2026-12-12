# SPDX-License-Identifier: AGPL-3.0-or-later
.PHONY: setup dev check engine-check contract-check web-check shell-check fmt contract installer version-check

setup:  ## install the webview packages and the engine environment
	npm ci
	cd engine && env -u VIRTUAL_ENV uv sync

dev:  ## the app with hot reload (the engine starts through uv)
	npx tauri dev

check: engine-check contract-check web-check shell-check  ## everything CI runs, except the installers

engine-check:
	cd engine && env -u VIRTUAL_ENV uv run ruff format --check . && env -u VIRTUAL_ENV uv run ruff check . \
		&& env -u VIRTUAL_ENV uv run ty check src && env -u VIRTUAL_ENV uv run pytest

contract:  ## regenerate src/contract.ts from the engine's models
	npm run gen:contract

contract-check:
	node scripts/gen-contract.mjs --check

web-check:
	npx biome check . && npx tsc -b && npx vitest run

shell-check:
	cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && env -u VIRTUAL_ENV cargo test

fmt:
	cd engine && env -u VIRTUAL_ENV uv run ruff format . && env -u VIRTUAL_ENV uv run ruff check --fix .
	npx biome check --write .
	cd src-tauri && cargo fmt

installer:  ## this machine's installers, built the way CI builds them; FAST=1 skips LTO for quicker test builds
	scripts/build_installer.sh

version-check:  ## every versioned file agrees (set one with: node scripts/version.mjs set X.Y.Z)
	node scripts/version.mjs check
