// Shared by local excerpts, worker mounts and server ZIP readers.
export const sensitive = /(?:^|[\\/])(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.gnupg|id_(?:rsa|ed25519|dsa|ecdsa)(?:\..*)?|(?:[^/]*[-_.])?(?:credentials?|secrets?|private[-_]?key|service[-_]?account|api[-_]?key|tokens?)(?:[-_.][^/]*)?|[^/]+\.(?:pem|key|p12|pfx|jks|keystore))(?:[\\/]|$)/i;
