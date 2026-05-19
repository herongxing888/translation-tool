# Spike 2 — YouTube Timedtext Extraction

Tested: <YYYY-MM-DD>

## Video samples
| URL | Strategy 1 (playerResponse) | Strategy 2 (direct URL) | Strategy 3 (DOM) |
|---|---|---|---|
| <video1> | <ok / failed + why> | <ok / failed + why> | <ok / failed + why> |
| <video2> | | | |
| <video3> | | | |

## Field paths verified
- `ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks` → [confirmed / different path: …]
- Each captionTrack has: baseUrl, languageCode, kind ("asr" for auto-generated), name.simpleText
- timedtext json3 events shape: `{ tStartMs, dDurationMs, segs: [{utf8: "..."}] }` (verify)

## Decisions for Phase 5
- Primary strategy: <1 or 2>
- Fallback order: <1 → 2 → 3>
- Auth/cookies needed for Strategy 2? <yes/no>
- Edge case: videos without captions → <how to detect>
