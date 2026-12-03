---
title: The Hurl CLI and CI
description: Run the same files outside Hurli, with the same environments, in your terminal and CI.
---

Your collection is plain Hurl. Anything Hurli runs, the [Hurl CLI](https://hurl.dev/docs/installation.html) runs too, so you can check requests in Hurli and run them in CI unchanged.

## What Hurli runs

For each run, Hurli calls its bundled Hurl with:

- the file's text, with the file's own folder as Hurl's file root, so `file,…;` paths resolve as they do on disk;
- `--variables-file` and `--secrets-file` for the selected environment;
- `--connect-timeout 10 --max-time 30`, unless the request's `[Options]` set their own;
- `--from-entry` and `--to-entry` for **Run only this request** and **Run to here**.

## The same run in a terminal

With an environment named `staging`, using `.env`, `.env.staging` and `.env.secrets` from the collection's top level:

```sh
hurl --variables-file .env --variables-file .env.staging \
     --secrets-file .env.secrets \
     --connect-timeout 10 --max-time 30 \
     --test users/get-user.hurl
```

Later `--variables-file` options override earlier ones, matching Hurli's order. Add `--secrets-file .env.secrets.staging` if you have environment secrets. Hurli lets a secret replace a variable of the same name; on the command line, give each name in only one file.

`--test` reports each file's result instead of printing the last response, which is what you want in CI.

[Keychain secrets](/docs/environments/#keychain-secrets) aren't in any file, so pass them yourself with `--secret name=value`.

## In CI

Install Hurl ([installation](https://hurl.dev/docs/installation.html)), check out the repository, and run the files. In CI, pass secrets with `--secret name=value` from the CI system's secret store instead of a secrets file:

```sh
hurl --test --variables-file .env --variables-file .env.staging \
     --secret api_key="$API_KEY" \
     --glob "**/*.hurl"
```

Hurli bundles Hurl. Use the same version in CI to avoid differences.
