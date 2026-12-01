---
title: Environments and secrets
description: Variable files per environment, secrets kept out of your repository, and how Hurli warns about credentials.
---

Hurli uses Hurl's own variable files, so the same files work with the Hurl CLI. Put them anywhere in the collection.

## Files

| File | Holds |
|---|---|
| `.env` | Variables shared by every environment |
| `.env.<name>` or `<name>.env` | Variables for the environment `<name>` |
| `.env.secrets` or `secrets.env` | Secrets shared by every environment |
| `.env.secrets.<name>` or `<name>.secrets.env` | Secrets for the environment `<name>` |

Each file is Hurl's `name=value` format, one per line, with `#` comments:

```
# .env.staging
host=https://staging.example.com
user_id=42
```

Use them in requests as `{{host}}`, `{{user_id}}`.

## Choosing an environment

Pick the environment from the menu in the editor's toolbar, or with **Use environment** in the command palette (<kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>). Every run uses it until you choose another.

When a name is set in more than one file, the later one in this list wins:

1. shared variables
2. the environment's variables
3. shared secrets
4. the environment's secrets

## Secrets

Secrets work like variables, but Hurl masks their values: wherever Hurli shows a request, a response or a captured value, a secret appears as `***`.

Keep secrets files out of version control. When you save a secrets file that Git doesn't ignore, Hurli warns you first. Add the file to `.gitignore`.

## Credentials typed into a request

A password, token or API key written directly in a request, instead of as a `{{variable}}`, is stored in the file for anyone who can read it. The Auth tab marks it, and saving the file asks first. Move the value into a secrets file and refer to it by name.
