import { spawn, ChildProcess } from "child_process";
import { EventEmitter } from "events";
import { DEFAULT_SYSTEM_PROMPT, StealthNotesSettings } from "./types";

export class ClaudeBridge extends EventEmitter {
	private process: ChildProcess | null = null;
	private settings: StealthNotesSettings;
	private vaultPath: string;

	constructor(settings: StealthNotesSettings, vaultPath: string) {
		super();
		this.settings = settings;
		this.vaultPath = vaultPath;
	}

	send(prompt: string, claudeSessionId?: string | null): void {
		if (this.process) return;

		const args: string[] = [
			"-p", prompt,
			"--output-format", "stream-json",
			"--verbose",
			"--include-partial-messages",
			"--dangerously-skip-permissions",
		];

		if (claudeSessionId) {
			args.push("--resume", claudeSessionId);
		}

		if (this.settings.model) {
			args.push("--model", this.settings.model);
		}

		if (this.settings.allowedTools) {
			args.push("--allowedTools", this.settings.allowedTools);
		}

		if (this.settings.permissionMode) {
			args.push("--permission-mode", this.settings.permissionMode);
		}

		const systemPrompt = this.settings.systemPrompt || DEFAULT_SYSTEM_PROMPT;
		args.push("--append-system-prompt", systemPrompt);

		const cwd = this.settings.workingDirectory || this.vaultPath;

		this.process = spawn(this.settings.claudePath || "claude", args, {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
		});

		let buffer = "";

		this.process.stdout?.on("data", (data: Buffer) => {
			buffer += data.toString();
			const lines = buffer.split("\n");
			buffer = lines.pop() || "";

			for (const line of lines) {
				if (!line.trim()) continue;

				let parsed: any;
				try {
					parsed = JSON.parse(line);
				} catch {
					continue;
				}

				if (parsed.type === "system") {
					this.emit("session-id", parsed.session_id);
				} else if (
					parsed.type === "stream_event" &&
					parsed.event?.type === "content_block_delta" &&
					parsed.event?.delta?.type === "text_delta"
				) {
					this.emit("text-delta", parsed.event.delta.text);
				} else if (parsed.type === "result") {
					this.emit("session-id", parsed.session_id);
					this.emit("cost", parsed.total_cost_usd);
					this.emit("message-complete", parsed.result);
				}
			}
		});

		this.process.stderr?.on("data", (data: Buffer) => {
			const msg = data.toString().trim();
			// Ignore known harmless warnings from Claude CLI
			if (!msg || msg.includes("no stdin received") || msg.includes("Warning:")) return;
			this.emit("error", new Error(msg));
		});

		this.process.on("close", () => {
			this.process = null;
			this.emit("done");
		});
	}

	abort(): void {
		if (this.process) {
			this.process.kill("SIGINT");
			this.process = null;
		}
	}

	isStreaming(): boolean {
		return this.process !== null;
	}

	destroy(): void {
		this.abort();
	}
}
