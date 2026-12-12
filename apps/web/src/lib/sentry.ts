/** Errors only. By default this SDK also collects bodies, headers, cookies, addresses and AI prompts, none of which should leave the app. */
export const sentryOptions = (dsn: string) => ({
  dsn, tracesSampleRate: 0.1,
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false }, databaseQueryData: false, queues: false, stackFrameVariables: false },
});
