# Changelog

## 0.1.4

- Support DSH `0.4.0-rc.1` without dropping previous versions. Native tool lookup, checkout, and return are unchanged, as are the default preset and permissions.

## 0.1.3

- Add DSH `0.4.0-alpha.2` support without dropping previous versions. Re-tested preset composition and native lookup, checkout, and return; no change to default mode or tool permissions.

## 0.1.2

- Support DSH `0.3.0-rc.5` and `0.4.0-alpha.1` alongside the previously supported `0.3.0-rc.3` and `0.3.0-rc.4`.
- Keep workflow available on 0.3 and omit its removed plugins on 0.4. The default preset, native checkout behavior, and tool permissions are unchanged.

## 0.1.1

- First public release. Adds an opt-in On-demand toolbox session preset without changing the Standard preset or existing sessions.
- Finds existing tools by name or task in English and Chinese. Supports per-turn borrowing and short-lived preparation for follow-up turns.
- Resolves the native tool registry through the host installation, rather than loading a separate copy from the user's profile.
- Declares support for DSH `0.3.0-rc.3` and `0.3.0-rc.4`, without admitting untested DSH releases.
- Includes English and Chinese installation guides, an MIT license, and reproducible tests with no private workspace dependencies.
