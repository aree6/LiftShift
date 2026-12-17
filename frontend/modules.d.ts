declare module 'posthog-js/dist/posthog-recorder' {
  const recorder: any;
  export default recorder;
}

declare module '*.wasm?url' {
  const url: string;
  export default url;
}
