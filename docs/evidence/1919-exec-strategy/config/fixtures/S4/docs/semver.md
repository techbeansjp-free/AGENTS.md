# semver

Implement in `src/semver.mjs`, following SemVer 2.0.0 and npm range semantics.

- Versions are `MAJOR.MINOR.PATCH` with optional `-PRERELEASE` and `+BUILD`. Numeric identifiers must not have leading zeros. Invalid input throws `TypeError`.
- `compareSemver(a, b)` returns -1, 0 or 1 using SemVer 2.0.0 precedence (section 11). Build metadata is ignored.
- `satisfies(version, range)`: a range is one or more comparator sets joined by `||`. A set is space-separated comparators, all of which must hold. Comparators are `=`, `>`, `>=`, `<`, `<=` followed by a version, a bare version (exact), `^X.Y.Z` and `~X.Y.Z`.
  - `^1.2.3` is `>=1.2.3 <2.0.0-0`, `^0.2.3` is `>=0.2.3 <0.3.0-0`, `^0.0.3` is `>=0.0.3 <0.0.4-0`. `~1.2.3` is `>=1.2.3 <1.3.0-0`.
  - A version with a prerelease satisfies a set only if some comparator in that set has a version with a prerelease and the same MAJOR.MINOR.PATCH (npm rule). For example `1.3.0-beta` does not satisfy `^1.2.3`, but `1.2.4-beta` satisfies `>=1.2.4-alpha`.
- `maxSatisfying(versions, range)` returns the highest version string that satisfies the range, or `null`.
