export function cloudflareFetch(
  fetcher: (request: Request) => Promise<Response>,
): typeof fetch {
  return (input, init) => {
    const options = { ...init, redirect: "manual" as const };
    delete options.credentials;
    // The transport rejects 3xx responses. Never forward the key to a Location.
    return fetcher(new Request(input, options));
  };
}
