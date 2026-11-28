# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-11-28

### Added
- Express server bound to the local network that prints its LAN URL on startup.
- Access token auth: a random token is generated into `.env` on first start.
  Every `/api/*` request needs it as an httpOnly cookie or bearer header.
- Sign-in by link (`?token=...` sets the cookie and strips the token from the URL)
  or by pasting the token on the sign-in screen.

[Unreleased]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/sithija-jayasinghe/mac-dock/releases/tag/v0.1.0
