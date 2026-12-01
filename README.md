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

Try it

Download this repo and open key-vault.html in your browser.

⚠️ Right now this is a UI preview. Nothing is saved or encrypted yet, so please don't paste real keys into it.

Roadmap

	☐︎	Store keys in an encrypted local vault (using a well-tested crypto library, not homemade encryption)
	☐︎	Command line tool: keyvault run loads keys into your terminal session only
	☐︎	Write keys into a project's .env file with one command
	☐︎	Desktop app version
	☐︎	Import from an existing .env

Contributing

Ideas, bug reports, and pull requests are welcome. If you've got a feature you'd love in a key vault, open an issue.

Security note

Never commit real API keys or .env files to a public repo. This project's .gitignore already skips .env.

License

MIT, see LICENSE.

Built by @Milesdevbuilds
