🔐 Key Vault

Tired of digging through your clipboard every minute for that one API key? Same, I've been through the pain. So I built Key Vault: Notepad, but for API keys.

What it does

Key Vault is a simple place to keep all your API keys so you can find and copy them fast.

	•	Search by key name or tag
	•	Tag keys by service (OpenAI, Stripe, ElevenLabs, and so on)
	•	Copy a key in one click
	•	Copy as export to paste a ready-made export NAME=value line into your terminal
	•	Show / hide values so nothing sits on screen
	•	Add and delete keys

Run it

Key Vault is a Tauri desktop app. You need Node.js and the Rust toolchain (https://tauri.app/start/prerequisites/).

	npm install
	npm run dev        # run the app
	npm run build      # build an installer

Keys are stored in an encrypted vault file (Argon2id key derivation, AES-256-GCM) in your app data folder. Copied keys are cleared from the clipboard after 30 seconds, and the vault locks itself after 5 minutes of inactivity. If you forget your master password, the vault cannot be recovered.

Roadmap

	☑︎	Store keys in an encrypted local vault (using well-tested crypto libraries, not homemade encryption)
	☑︎	Desktop app version
	☐︎	Command line tool: keyvault run loads keys into your terminal session only
	☐︎	Write keys into a project's .env file with one command
	☐︎	Import from an existing .env

Contributing

Ideas, bug reports, and pull requests are welcome. If you've got a feature you'd love in a key vault, open an issue.

Security note

Never commit real API keys or .env files to a public repo. This project's .gitignore already skips .env.

License

MIT, see LICENSE.

Built by @Milesdevbuilds
