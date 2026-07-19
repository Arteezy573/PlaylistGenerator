// The `NeteaseCloudMusicApi` package is an optional dependency (see package.json
// "optionalDependencies") and is not installed by default. This ambient
// declaration lets `src/main/index.ts` reference it in a dynamic import without
// requiring the package (or its types) to be present at typecheck/build time.
declare module 'NeteaseCloudMusicApi';
