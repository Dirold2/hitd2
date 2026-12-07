# Changelog

## [2.0.10] - 2026-12-07

### Fixed

- Close internally created HTTP transports through `HITApi.close()` and route Node HTTP text requests through non-persistent `node:http`/`node:https` agents so short-lived searches and smoke examples exit promptly. Injected HTTP clients/fetch remain caller-owned, and repeated close calls are safe.

## [2.0.6] - 2026-11-21

### Added

- Added optional recording version classification with support for original, slow, and sped_up variants.
- Added conservative duration-based version detection with confidence and evidence metadata.
- Added original recording prioritization when related versions are detected.
- Added albums metadata to TrackMeta, supporting multiple album relationships per recording.
- Added Hitmos JSON-LD structured data parsing for MusicRecording, MusicAlbum, and artist metadata.
- Added album tracklist completeness detection through explicit track counts and resolved track references.
- Added support for nested MusicGroup.track, MusicAlbum.track, ItemList, and ListItem structures.
- Added dedicated Hitmos RSC and structured-data modules.

### Changed

- Improved Hitmos metadata extraction using Next.js Flight (RSC) payloads and JSON-LD.
- Improved track metadata enrichment while preserving provider-supplied metadata.
- Improved album relationship resolution using explicit inAlbum and MusicAlbum.track references.
- Prevented album membership from being inferred from track title annotations.
- Kept incomplete artist-page tracklists distinguishable from complete album tracklists.
- Improved RSC payload parsing compatibility and retained legacy HTML fallbacks.
- Preserved separate recording identities when matching titles have different durations.

### Tests

- Added Hitmos structured data and album relationship tests.
- Added coverage for incomplete artist discographies and complete album tracklists.
- Added regression coverage for RSC parsing and provider compatibility.
- Verified existing search, initialization, scoring, retry, streaming, album, and audio URL tests.
- Verified TypeScript examples and production builds.

## [2.0.5] - 2026-11-21

### Added

- Added detailed search diagnostics with per-mirror timing, outcomes, and track counts.
- Added audio probe metrics, including HTTP request time, time to first byte, response body read time, bytes received, redirects, and HTTP status.
- Added optional `onDiagnostic` callback for monitoring search performance.

### Improved

- Optimized audio source verification by extracting audio URLs directly from search results when available, avoiding unnecessary track page requests.
- Improved source verification with adaptive probing: preferred sources are checked first, and alternative sources are attempted only when necessary.
- Reduced the default result collection window from 200 ms to 100 ms to return search results faster.
- Improved parallel provider search and result collection.
- Improved source ranking using availability and response latency information.
- Reduced unnecessary network requests during audio verification.

### Fixed

- Improved `AbortSignal` propagation and cancellation handling across provider requests.
- Fixed cancellation race conditions in search requests.
- Improved timeout handling and cleanup of request timers and event listeners.
- Improved audio probe diagnostics and availability metadata.

## [2.0.2] - 2026-11-04

- Add lazy, backpressured `HITApi.streamTrack(trackId, options?, signal?)` with independent cancellation, prompt pending-next/return handling, status/body checks and safe reader cleanup.
- Export `HITApiOptions`, `StreamTrackOptions`, `StreamTrackAudio`; add injectable `fetchAudio` and URL-free selected-file quality callback. Keep getAudio/getTrack and probe behavior compatible.
- Redact streaming failures, cancel late responses, and document non-abortable provider resolution and metadata confirmation requirements. Add deterministic offline streaming tests.

## [2.0.1] - 2026-11-04

- Add optional, concurrent-safe `HITApi.initialize(options?)` startup diagnostic search and exported `InitializeOptions`, `InitializationReport`, `ProviderInitializationStatus`: default query `music`, 1500ms provider budget, no audio verification, five-minute per-instance cooldown.
- Temporarily skip whole failed provider groups in subsequent searches, including ordinary search failures; retry automatically after cooldown. Empty HTTP+parse success and successful mirror fallback remain healthy. All-provider initialization failure returns statuses rather than rejecting startup; no permanent disable or background probes.
- Preserve `onDiagnostic` event semantics using a shared mirror-chain helper; add offline initialization, cooldown expiry/recovery, fallback, isolation and concurrent/idempotent regression tests.

- Add opt-in `SearchOptions.onDiagnostic` and exported `SearchDiagnostic` union: per-attempt mirror provider/host, success/error/timeout, duration and successful metadata count; one total completion duration/result count, including empty and rejected calls.
- Keep diagnostic events free of queries, URLs, auth, HTML and error details; ignore callback throws/rejections without changing provider waiting, failover or ranking. Add offline regression coverage.

## [2.0.0] - 2026-11-03

### Migration

- `search()` now queries configured providers concurrently and verifies a bounded set of audio sources by default; it returns `SearchTrack[]` with `url`, `host`, and `sources`.
- Pass `track.url` to `getAudio()`/`getTrack()` and persist full URLs instead of bare numeric IDs; ambiguous IDs now throw rather than selecting an unrelated source.
- Search may issue additional page/CDN requests and wait for bounded provider/probe deadlines. Use `{ verifyAudio: false }` only when metadata-only results are intended.

### Changes

- Update `hyperttp` to `^0.7.4`.

- Replace single-provider `search()` with concurrent provider-group search and bounded, abortable selected-track/audio-sample verification by default.
- Export source-aware `SearchTrack`, `SearchSource`, `SearchAvailability`, and `SearchOptions`; group conservative metadata matches, prefer available sources, preserve every source ID/URL, and reject ambiguous bare-ID lookups.
- Share a five-second search deadline across each provider’s mirrors; isolate partial failures, avoid stale search caches, and add deterministic aggregation/cancellation/probe tests.

- Add opt-in `smoke:audio` diagnostics across three providers: timed search, audio resolution and bounded MP3 download checks, with optional full-response download.

- Add `getAlbumByUrl()` for Hitmo.net, exported `Album`/`AlbumTrack` types and structured `AlbumError`; preserve album order, bind membership to the requested album, and expose pagination completeness.
- Use public `fileId` track URLs for album entries, retain internal IDs as `sourceId`, and add offline album regression coverage.

- Add a third `hitmonet` provider for `music.hitmo.net`, with `/track/<id>` pages and `/search/<query>?type=tracks` searches.
- Bind Hitmo.net metadata and audio to the selected RSC `item`; reject conflicting data and never fall back to recommendations, radio, or download markup.
- Include the new site in default discovery and environment configuration, trust Hitmo.net audio CDNs, and retain source-host-aware ID resolution.
- Add offline provider and public API regression tests for the third format, route selection, search sources, and unsafe/conflicting audio data.

## [1.3.0] - 2026-11-01

- Require exact normalized artist/title intent for structured searches and all whole-word tokens for plain queries; retain explicitly requested alternate versions.
- Preserve version distinctions during search deduplication and rank before duplicate selection.
- Read all Hitmos RSC track arrays and reject conflicting audio URLs for the requested ID.
- Validate Hitmoz search routes against declared IDs and use only selected-track metadata for track-page parsing.
- Export `AudioExtractionError` for missing or ambiguous verified audio; remove the unverified play-API fallback and preserve active hosts for extraction failures.
- Support `rue.hitmoz.org` alongside `rus.hitmos.fm` and legacy aliases using shared host lists.
- Configure domain/TLD migrations with provider-specific `HITD2_MIRRORS` and exact CDN trust via `HITD2_AUDIO_HOSTS`; retain `HITD2_HOSTS` as an ordered discovery override and built-in defaults when unset.
- Accept new `hitmos.fm` and `hitmoz.org` subdomains in direct track URLs and host discovery without package updates; enforce domain boundaries when selecting providers.
- Validate host-probe status and redirect/canonical domains, bound probe duration, and reject discovery when no host is available.
- Preserve search-source hosts for subsequent ID-based lookups and isolate cached search metadata by host.
- Propagate search HTTP failures rather than caching error pages as empty search results.
- Validate audio URL protocols, credentials, and domain boundaries; reject lookalike domains.
- Resolve relative Hitmoz cover URLs against the source host.
- Remove live host discovery from provider fixture tests; add offline regression coverage for environment configuration, discovery order, source preservation, track/version matching, malformed metadata, conflicting audio URLs, and unsafe routes.

## [1.2.5] - 2026-10-29

- Improve search-result validation, ranking, de-duplication, and caching; reject obviously non-musical results while retaining legitimate alternate versions.
- Improve structured `artist - title` searches: require both artist and full title matches, and exclude candidates with no relevant query terms.
- Add fixture-free scoring coverage for artist/title searches and generic relevance filtering.
- Keep separate host-aware caches for search metadata, track metadata, and audio URLs; return defensive copies so callers cannot mutate cached values.
- Accept supported Hitmo track URLs directly in `getTrack()` and `getAudio()`, with validation of protocols, hosts, credentials, and track IDs.
- Extract and normalize cover URLs from Hitmos and Hitmoz search results, including lazy-loaded and `srcset` images.
- Harden request construction and session-cookie handling, and update `hyperttp` to `0.6.2` plus development tooling dependencies.
- Add examples for search and direct track/audio URL resolution.

## [1.2.4] — 2026-10-20

- Upgrade to `hyperttp` 0.6 and update development tooling dependencies.

## [1.2.3] — 2026-10-16

- Support Hitmos RSC `list` and `tracks` arrays when they are not followed by a `footer` field.
- Add deterministic regression coverage for missing tracks, cache/retry behavior, and track-bound audio extraction without live Hitmo requests.

## [1.2.2] — 2026-10-07

- Add exported `TrackNotFoundError` for track pages returning HTTP 404 or 410.
- Do not cache error pages; cache missing track IDs for three minutes to avoid repeated requests.
- Preserve the active host when a specific track is missing, while retaining retry/failover for 429, 5xx, and transport errors.
- Bind Hitmos/Hitmoz audio extraction to the requested track data and never select arbitrary MP3 URLs from page markup.
- Resolve relative Hitmoz `/get/music/...` URLs from a selected track's metadata against the source host.
- Read the raw HTML response body under Bun, where Hyperttp may expose parsed HTML through `response.data`; this restores Hitmoz track metadata and audio URL extraction.
- Filter RSC Hitmos search entries without a matching `/song/<id>` link when server-rendered links are available, while retaining RSC-only search responses.
- Support multiline and single-quoted Next/RSC script payloads emitted by Hitmos.

## [1.2.1] — 2026-09-02

- Add an HTML parsing adapter and fixture-based provider tests.
- Restore Hyperttp 0.5.x compatibility by passing request URLs and headers to `HyperClient`.
- Preserve the source host for track and audio URL lookups.
- Extract Hitmoz audio URLs from `data-musmeta` and `/get/cuts/...mp3` markup.
- Reject radio and generic stream URLs when selecting an audio source.
- Verify smoke tests with Bun and Node.

## [1.2.0] — 2026-07-01

- Bump version in package.json

## [1.1.1] — 2026-06-27

- Fixes and improvements

## [1.1.0] — 2026-06-27

- Feature release

## [1.0.0] — 2026-06-27

- Initial stable release
