# Handhold v13 single-image local bridge

Only the existing VOZEB page SSE protocol is used, with a private independent nonce and loopback listener. This helper cannot generate/retry, delete, change app code/services, move existing images or modify the unresolved task/configurations. Read current `connection.json` privately; shell routes use `x-film-bridge-token`.

1. Fresh `canvas_get_state` through `/tools`, `/snapshot`, then `/freeze-baseline` with `expectedSnapshotSHA256`. Actual72/83 must match the previous real snapshot, except the **exact** K14 confirmed note content recorded in the actual `image-generation-reunion-v12.json.canvasNoteConfirmation`.
2. Submit `confirm-K14-title-v13-ops.json`: exactly one `update_node` with `patch.title` for `text-reunion-keyframes-v12`. Its confirmed content and every other field remain unchanged. After actual callback, fresh state/snapshot then `/freeze-adopted`. All72 nodes/83 edges are then protected.
3. UI-upload one actual K15 PNG, then `/plan` `{newImages:{K15:<actualID>},noteId:'text-handhold-keyframe-v13'}`. Apply only that new image's layout/natural dimensions, exact `policy.newNote`, `conn-handhold-v13-K15-result` from `config-film-workflow-v01-K15-image`, and viewport.
4. `/verify?complete=1` checks only this batch layout:74/84,26 image nodes (25 successful media and preserved one needs-review task),29 notes,19 idle configs,0 videos. The whole asset stage remains incomplete, K11 stays unconfirmed, and K16/K17 are untouched.

`verify-handhold-v13.mjs` reads the actual UI ZIP/spec/live only. Spec `images.K15:{id,title,sha256,naturalWidth,naturalHeight,width,x,y}` and `note:{id,x,y,width,height}`. It validates preserved confirmed K14 content, title-only correction, full72/83 protection,25 actual media hashes and original PNG sizes, K11 pending and old task metadata unchanged. Mother tasks:15 with images,13 confirmed,K11/K15 pending,K16/K17 unmade;16 current keyframe PNGs because K14A/B are two images in one task.

Two in-memory protection tests, no fixture media or fabricated delivery reports. HTTP202 means pending; read the returned result URL. Known client identities support late callbacks after SSE close and dispatched apply calls never replay. `/health` is read-only, `/shutdown` stops this helper alone after pending applies finish.
