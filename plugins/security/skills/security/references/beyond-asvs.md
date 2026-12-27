# Beyond ASVS: four extra requirements and customer checklists

## Four requirements ASVS does not have

X1 and X2 apply to every project with sign-in or deployed JavaScript, X3 to
every project with a domain, X4 to every program that opens TLS connections
itself, with the same weight as an ASVS L2 requirement.

**X1. Session tokens and other bearer secrets are stored only as a hash.**
Session tokens, remember-me tokens, download links, calendar keys, API keys,
invitation and reset codes: the server keeps SHA-256 of a random value of at
least 128 bits (a slow password hash is not needed for random values) and
compares in constant time. This covers in-memory stores (Redis, Valkey,
Memcached) too: the key is the hash, and the store has a password. Why: any
process that can read the store or a backup otherwise signs in as every
user at once. ASVS 5.0 asks for this only for passwords (V11.4.2) and
one-time recovery codes (V6.5.2) and leaves session storage open. A code
short enough to type, under 112 bits, needs a salted password hash instead
(V6.5.2).

How to check: find where tokens are created and looked up (grep for the
cookie name, `session`, `token`, `crypto/rand`, `OsRng`), read what is
written to the store. On the live server take a few keys with `SCAN` (`KEYS`
blocks Redis while it runs) and have the command print only the length and the
character set of each: a key that isn't hashed is a working token. Compare
them with the length and format of a fresh token.

**X2. Deployed JavaScript is compared against known hashes on a timer.**
The build writes a manifest of SHA-256 sums of every JS file it ships; a
timer on the server (or an outside probe) fetches the live files, compares,
and alerts on any difference. Third-party scripts loaded from other hosts
are pinned the same way or carry `integrity` (SRI). Why: a changed file on
the server or a compromised CDN otherwise goes unnoticed until a user
reports it. Outside ASVS, PCI DSS 4.0.1 requires a similar control for
payment pages (6.4.3, 11.6.1).

How to check: is there a manifest in the build output, a timer that reads
it, and an alert path that reaches a person? Change one byte in a copy and
see the alert fire.

**X3. Every domain of the project states who may send mail from it.**
All domains the project owns or controls count: the main one, the old one,
reserved and redirect-only domains, and subdomains that send mail.

- A domain **without mail**: null MX `MX 0 .` (RFC 7505), `TXT "v=spf1 -all"`
  on the domain, `TXT "v=DMARC1; p=reject"` on `_dmarc`. Optional: an empty
  DKIM key `*._domainkey TXT "v=DKIM1; p="`.
- A domain **with mail**: MX of the provider that really receives it;
  exactly one SPF record that lists only the services that really send
  (mail provider, the site's SMTP, newsletters), ends in `-all` or `~all`
  and needs at most 10 DNS lookups; a DKIM key for every sending service, at
  least 1024 bits, 2048 where the provider allows; DMARC `p=quarantine` or
  `p=reject` (`p=none` only during a rollout with an end date).

Why: without these records anyone can send email in the domain's name to your
staff, partners and users, and receiving servers accept it. A parked or reserve
domain is the easiest target: nobody watches it. A domain whose mail is planned
but not set up yet gets the records of a domain without mail today, not on the
day the mail starts.

How to check, against the authoritative name servers (`dig +short NS <d>`; for
a subdomain, those of its parent zone). If your network blocks DNS queries, run
them from another host:

```
dig +short MX <d> @<ns>
dig +short TXT <d> @<ns> | grep -i spf
dig +short TXT _dmarc.<d> @<ns>
dig +short TXT <selector>._domainkey.<d> @<ns>
```

The DKIM selector is `s=` in the `DKIM-Signature` header of an email the
service sent. For a domain with mail, also ask the user for one real email from
each service, sent to a mailbox they control, and read `Authentication-Results`
in it: `spf=pass`, `dkim=pass`, `dmarc=pass`. A record that exists but fails on
a real email is a fail.

**X4. TLS connections a program opens use post-quantum key exchange.** The
client offers `X25519MLKEM768` first and falls back to a classical group
(X25519, P-384) when the server does not know it. Why: recorded traffic can be
kept and decrypted once a quantum computer can break X25519, and the hybrid is
at least as strong as X25519 alone. ASVS 5.0 asks at Level 2 only that
algorithms can be replaced later (V11.2.2).

- **Rust**: rustls 0.23.48 or newer with the `aws_lc_rs` provider and no
  `ring`. From that version `X25519MLKEM768` is first in the defaults; before
  it the order depended on the feature `prefer-post-quantum`. The `ring`
  provider has no post-quantum exchange and is deprecated in rustls for that
  reason. Signatures, HMAC and random numbers move too: `aws-lc-rs` keeps the
  API of `ring`. The build needs a C compiler (`clang-cl` for Windows on ARM)
  and CMake only for FIPS; `buildRustPackage` in nixpkgs demands a system
  AWS-LC unless `AWS_LC_SYS_USE_SYSTEM=0` is exported.
- **Go**: built with 1.24 or newer, `go 1.24` or later in `go.mod` (it sets
  the GODEBUG defaults), `CurvePreferences` left nil and no `tlsmlkem=0`.
- **OpenSSL and what is built on it**: 3.5 or newer with default groups.
- **Exception**: a dependency that has no other provider, or a platform where
  `aws-lc-rs` does not build. Write the reason next to the line in
  `Cargo.toml` and check that the exchange is still post-quantum (some crates
  add ML-KEM on top of `ring`).

How to check:

1. `cargo tree --workspace -i ring -e normal,build --target all` says that there
   is nothing to print or that `ring` matches no package. `Cargo.lock` is no
   evidence: it lists `ring` as an optional dependency of rustls even when
   nobody builds it. Look at the features you enable too: `tls-rustls` in sqlx
   and `rustls-tls` in lettre bring `ring` without naming it.
2. A test on the program's own TLS configuration: the first of
   `crypto_provider().kx_groups` is `X25519MLKEM768`.
3. Live, against a server that accepts nothing else:
   `openssl s_server -tls1_3 -groups X25519MLKEM768 -cert c.pem -key k.pem`;
   a program that connects offers it. Against a real host read
   `negotiated_key_exchange_group()`; to see whether the host accepts it, run
   `openssl s_client -tls1_3 -groups X25519MLKEM768 -connect <host>:443`.
   A host that refuses is not a fail; a program that cannot fall back is.
   Both commands need OpenSSL 3.5 or newer. The `openssl` that comes with
   macOS is LibreSSL and stops with `Failed to set groups`, which says nothing
   about the host.

## Customer checklists

Corporate customers often send their own list of web security measures, and
some items may be out of date. Treat it as the customer's requirement: answer
each item. Do not quote it in public material; restate
the measure in your own words. For each item:

1. find the ASVS requirement that covers it;
2. mark it **covered** (ASVS L2 asks the same or more), **stricter** (the
   customer asks more than ASVS: do it), or **outdated** (the measure
   conflicts with current practice: do the ASVS way and explain why);
3. answer the customer per item: what we do, where it is checked.

Common items and how they map:

| Measure, in plain words | ASVS 5.0 | Verdict |
|---|---|---|
| Declare the charset in headers, one encoding for all inputs | V4.1.1, V1.1.1 | covered |
| Encode special characters on input | V1.1.2, V1.2.1 | outdated: encode on output for the context, store the original |
| Parameterized SQL | V1.2.4 | covered |
| Strip SQL keywords and metacharacters from input | V1.2.4, V2.2.1 | outdated: blocklists break legitimate text and are bypassed; parameterize instead |
| Ban particular HTML tags in user input | V1.3.1 | outdated: sanitize with an allowlist sanitizer |
| No dynamically generated JavaScript (`eval`, `new Function`, scripts built from strings) | V1.3.2, V3.4.3 (CSP without `unsafe-eval`) | covered |
| XML parsers without external entities and DTDs | V1.5.1 | covered |
| Validate input on the client and on the server | V2.2.1, V2.2.2 | covered; the server check is the one that counts |
| Cookies `HttpOnly` and `Secure` | V3.3.1, V3.3.4 | covered |
| Credentials sent with POST, not in the URL | V3.5.3, V14.2.1 | covered |
| Load scripts and styles from sources you control | V3.6.1 (L3), V15.2.4 (L3) | stricter than L2: self-host, or pin with SRI |
| Signed-in user can end the session; the server deletes it | V7.4.1, V7.4.4 | covered |
| Profile changes confirmed by re-authentication | V7.5.1 | covered (L2) |
| Protected resources only after sign-in | V8.2.1, V8.3.1 | covered |
| Referer header never used for authorization | V8.3.1 (server-side decisions only) | covered |
| Credentials stored only in protected form | V11.4.2, V13.3.1 | covered; add X1 for tokens |
| Authentication over TLS 1.2 or newer | V12.1.1, V12.2.1 | covered |
| No credentials or directory structure in files reachable by URL | V13.4.1, V13.4.3, V13.4.5, V13.3.1 | covered |
| Error pages without paths, code, SQL or database errors | V16.5.1, V13.4.2 | covered |
| Forms with confidential input not cached | V14.3.2 | covered |
| Review third-party JavaScript before use | V15.1.2, V15.2.4 (L3) | stricter than L2, which asks for an inventory: read the code before adding it, and add X2 |
| Hide the status code of an error | V16.5.1 | outdated: return the real status with a generic body; a 200 for an error breaks monitoring, caches and crawlers and hides nothing |
| Periodic hash check of JavaScript | none | stricter: X2 |
| Protection against phishing in the company's name | none | stricter: X3 |

ASVS goes further than such lists in several places customers rarely ask
about: cross-site request protection (V3.5.1–V3.5.3), separate hosts per
application (V3.5.4), rate limits on sign-in (V6.3.1), authorization on
every object (V8.2.2), an inventory of components (V15.1.2), security
event logging (V16.3). Mention them in the answer: they are the reason to
verify against ASVS and not only against the list.
