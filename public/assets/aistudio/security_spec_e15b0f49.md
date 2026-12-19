# KLADI AI Avatar Engine — Firestore Security Specification (Phase 0 & 5)

## 1. Data Invariants & Relationship Mapping

- **Master Source of Truth**: `/users/{userId}` is the owner-scoped parent root created once per verified Google-authenticated user (`uid == userId == request.auth.uid`). No PII (`email`, `phone`, `address`) is stored in Firestore.
- **No Base64 Blobs or JSON Strings**: Avatar and outfit thumbnails remain strictly in a local browser cache. Parametric DNA (`identity`, `outfit`, `lastOutfit`) is stored as native Firestore Maps with strict key allowlists and numeric/enum/hex validation.
- **Strict Subcollection Isolation**:
  - `/users/{userId}/avatars/{avatarId}` belongs exclusively to `userId`. Reads and writes verify the parent `/users/{userId}` document exists and matches `request.auth.uid`.
  - `/users/{userId}/outfits/{outfitId}` belongs exclusively to `userId`. Reads and writes verify the parent `/users/{userId}` document exists and matches `request.auth.uid`.
- **Referential Integrity**: If `activeOutfitId` is set (non-null) on an avatar write, `/users/{userId}/outfits/{activeOutfitId}` must exist.
- **Immutable & Temporal Fields**: `id`, `uid`, `ownerId`, and `createdAt` cannot change after creation. `createdAt` (on create) and `updatedAt` (on create and update) must equal `request.time`.
- **Verified Identity Only**: All write operations require `request.auth.token.email_verified == true`.
- **No Admin / RBAC Backdoor**: The app is strictly personal and owner-scoped; no `isAdmin()` override or role fields exist.
- **No User Enumeration**: `list` on `/users` is denied (`false`). `list` on `avatars` and `outfits` explicitly checks `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads

All 12 payloads below MUST return `PERMISSION_DENIED`:

1. **Unauthenticated read of another user's profile**: `GET /users/alice` with `auth = null`.
2. **Unverified email write**: `CREATE /users/bob` with `auth = { uid: 'bob', token: { email_verified: false } }`.
3. **Cross-user profile spoofing**: `CREATE /users/alice` signed in as `bob` (even with `uid: 'bob'` or `uid: 'alice'`).
4. **Profile enumeration**: `LIST /users` signed in as `alice`.
5. **Shadow field ("ghost field") injection on profile create**: `CREATE /users/alice` containing `{ uid: 'alice', displayName: 'Alice', role: 'admin', createdAt, updatedAt }`.
6. **Client-forged timestamp**: `CREATE /users/alice` with `createdAt = Timestamp.fromMillis(1000)` instead of `serverTimestamp()`.
7. **Orphaned subcollection write (Master Gate bypass)**: `CREATE /users/bob/avatars/av_1` before `/users/bob` exists.
8. **Cross-tenant avatar `ownerId` spoofing**: `CREATE /users/alice/avatars/av_2` signed in as `alice` with `ownerId: 'bob'`.
9. **ID poisoning (path length / invalid chars)**: `CREATE /users/alice/outfits/bad$id!with.chars` or ID > 128 characters.
10. **Denial-of-wallet string/blob injection**: `CREATE /users/alice/avatars/av_3` with `identityNotes` > 500 chars, or injecting a `thumbnail: "data:image/png;base64,..."` shadow field, or `name` > 48 chars.
11. **Value poisoning & immutable field tamper on update**: `UPDATE /users/alice/avatars/av_1` attempting to mutate `createdAt`, `ownerId`, `id`, or setting `identity.face.headWidth = 999` or `lastOutfit.outerwearColor = "not-a-hex"`.
12. **Unscoped cross-user list query & dangling `activeOutfitId`**: `LIST /users/alice/avatars` signed in as `bob`, OR `CREATE /users/alice/avatars/av_4` with `activeOutfitId: 'nonexistent_outfit'`.

## 3. Red Team Audit (Phase 5)

| Attack Vector | `/users/{userId}` | `/users/{userId}/avatars/{avatarId}` | `/users/{userId}/outfits/{outfitId}` | Status |
| :--- | :--- | :--- | :--- | :--- |
| Shadow Update (ghost keys) | Blocked by `hasOnly` + `affectedKeys().hasOnly` | Blocked by `hasOnly` + action `affectedKeys().hasOnly` | Blocked by `hasOnly` + action `affectedKeys().hasOnly` | PASS |
| Email Spoofing (`email_verified: false`) | Blocked by `isVerifiedOwner` | Blocked by `isVerifiedOwner` | Blocked by `isVerifiedOwner` | PASS |
| PII Blanket Read | No PII stored; `get` restricted to `isOwner`; `list: false` | `get`/`list` restricted to `isOwner` + `ownerId` | `get`/`list` restricted to `isOwner` + `ownerId` | PASS |
| Query Trust (`allow list`) | `allow list: if false` | Enforces `isOwner(userId) && resource.data.ownerId == request.auth.uid` | Enforces `isOwner(userId) && resource.data.ownerId == request.auth.uid` | PASS |
| Identity Spoofing | `data.uid == userId && data.uid == request.auth.uid` | `data.ownerId == userId && data.ownerId == request.auth.uid` | `data.ownerId == userId && data.ownerId == request.auth.uid` | PASS |
| Resource / ID Poisoning | `isValidId(userId)` + `.size()` on every string | `isValidId` + strict `.size()` & hex regex | `isValidId` + strict `.size()` & hex regex | PASS |
| Value Poisoning on Update | `isValidUserProfile(incoming(), userId)` called first | `isValidSavedAvatar(incoming(), userId, avatarId)` called first | `isValidSavedOutfit(incoming(), userId, outfitId)` called first | PASS |
| Orphaned Record / Master Gate | N/A (root) | `hasParentProfile(userId)` + `hasValidOutfitRef` | `hasParentProfile(userId)` | PASS |
