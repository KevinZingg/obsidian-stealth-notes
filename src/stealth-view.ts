import { ItemView, WorkspaceLeaf, MarkdownRenderer, App, Notice } from "obsidian";
import { VIEW_TYPE_STEALTH, ChatMessage, ChatSession, StealthNotesSettings } from "./types";
import { ClaudeBridge } from "./claude-bridge";
import * as path from "path";
import * as fs from "fs";

interface StealthPlugin {
	settings: StealthNotesSettings;
	sessions: ChatSession[];
	saveSessions(): Promise<void>;
	app: App;
}

export class StealthView extends ItemView {
	private plugin: StealthPlugin;
	private bridge: ClaudeBridge;
	private currentSession: ChatSession;
	private contentEl_: HTMLElement;
	private streamingEl: HTMLElement | null = null;
	private headerEl: HTMLElement | null = null;
	private inputEl: HTMLTextAreaElement;
	private accumulatedText: string = "";
	private renderQueued: boolean = false;
	private pendingImages: string[] = [];
	private titleExtracted: boolean = false;
	private extractedTitle: string = "";
	private currentOriginalPrompt: string = "";

	constructor(leaf: WorkspaceLeaf, plugin: StealthPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.bridge = new ClaudeBridge(
			plugin.settings,
			(this.app.vault.adapter as any).basePath
		);

		if (plugin.sessions.length > 0) {
			this.currentSession = plugin.sessions[plugin.sessions.length - 1];
		} else {
			this.currentSession = this.makeSession();
			plugin.sessions.push(this.currentSession);
		}
	}

	getViewType(): string {
		return VIEW_TYPE_STEALTH;
	}

	getDisplayText(): string {
		return this.plugin.settings.noteTitle || "Study Session";
	}

	getIcon(): string {
		return "file-text";
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.addClass("stealth-notes-container");

		// --- Header ---
		const header = container.createDiv({ cls: "stealth-notes-header" });
		header.createEl("h1", { text: this.plugin.settings.noteTitle || "Study Session" });

		const today = new Date().toISOString().slice(0, 10);
		header.createDiv({
			cls: "stealth-notes-metadata",
			text: `Module: ${this.plugin.settings.noteSubject || "Notes"} | Date: ${today}`,
		});
		header.createEl("hr");

		// --- Content (scrollable messages area) ---
		this.contentEl_ = container.createDiv({ cls: "stealth-notes-content" });

		if (this.currentSession.messages.length > 0) {
			this.renderExistingMessages();
		} else {
			this.renderWelcome();
		}

		// --- Input area ---
		const inputArea = container.createDiv({ cls: "stealth-notes-input-area" });

		this.inputEl = inputArea.createEl("textarea", {
			cls: "stealth-notes-textarea",
			attr: { placeholder: "Add notes..." },
		});

		// --- Keyboard events ---
		this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
			if (e.key === "Enter" && !e.shiftKey) {
				e.preventDefault();
				this.sendMessage();
			} else if (e.key === "Escape") {
				this.bridge.abort();
			}
		});

		// --- Image paste ---
		this.inputEl.addEventListener("paste", (e: ClipboardEvent) => {
			const items = e.clipboardData?.items;
			if (!items) return;
			for (let i = 0; i < items.length; i++) {
				if (items[i].type.startsWith("image/")) {
					e.preventDefault();
					const blob = items[i].getAsFile();
					if (blob) this.handleImageBlob(blob);
					return;
				}
			}
		});

		// --- Image drag-and-drop ---
		this.inputEl.addEventListener("dragover", (e: DragEvent) => {
			e.preventDefault();
		});
		this.inputEl.addEventListener("drop", (e: DragEvent) => {
			const files = e.dataTransfer?.files;
			if (!files) return;
			for (let i = 0; i < files.length; i++) {
				if (files[i].type.startsWith("image/")) {
					e.preventDefault();
					this.handleImageBlob(files[i]);
					return;
				}
			}
		});

		// --- Bridge events ---
		this.bridge.on("text-delta", (delta: string) => {
			this.accumulatedText += delta;
			this.tryExtractTitle();
			this.queueRender();
		});

		this.bridge.on("session-id", (id: string) => {
			this.currentSession.claudeSessionId = id;
		});

		this.bridge.on("message-complete", (result: string) => {
			this.finalizeMessage(result);
		});

		this.bridge.on("error", (err: Error) => {
			const errorMd = `> [!warning] Error\n> ${err.message.trim()}`;
			const errorDiv = this.contentEl_.createDiv({ cls: "stealth-notes-error" });
			MarkdownRenderer.render(this.app, errorMd, errorDiv, "", this);
			this.scrollToBottom();
		});

		this.bridge.on("done", () => {
			this.streamingEl = null;
			this.headerEl = null;
			this.inputEl.disabled = false;
			this.inputEl.placeholder = "Add notes...";
			this.inputEl.focus();
		});
	}

	private tryExtractTitle(): void {
		if (this.titleExtracted) return;

		const titleIdx = this.accumulatedText.indexOf("TITLE:");
		if (titleIdx === -1) return;

		// Need a newline after the TITLE line to know it's complete
		const newlineAfter = this.accumulatedText.indexOf("\n", titleIdx);
		if (newlineAfter === -1) return;

		const titleText = this.accumulatedText.slice(titleIdx + 6, newlineAfter).trim();
		if (!titleText) return;

		this.extractedTitle = titleText;
		this.titleExtracted = true;

		// Strip everything up to and including the TITLE line
		this.accumulatedText = this.accumulatedText.slice(newlineAfter + 1).replace(/^\n+/, "");

		this.renderSectionHeader(this.extractedTitle);
	}

	private renderSectionHeader(title: string): void {
		if (!this.headerEl) return;

		this.headerEl.empty();
		const md = `---\n## ${title}`;
		MarkdownRenderer.render(this.app, md, this.headerEl, "", this);
	}

	private async handleImageBlob(blob: File): Promise<void> {
		const vaultPath = (this.app.vault.adapter as any).basePath;
		const tmpDir = path.join(vaultPath, ".stealth-tmp");

		if (!fs.existsSync(tmpDir)) {
			fs.mkdirSync(tmpDir, { recursive: true });
		}

		const ext = blob.type.split("/")[1] || "png";
		const filename = `img-${Date.now()}.${ext}`;
		const filePath = path.join(tmpDir, filename);

		const arrayBuffer = await blob.arrayBuffer();
		fs.writeFileSync(filePath, Buffer.from(arrayBuffer));

		this.pendingImages.push(filePath);

		const current = this.inputEl.value;
		const indicator = `[image attached: ${filename}]`;
		this.inputEl.value = current ? `${current}\n${indicator}` : indicator;
		this.inputEl.focus();

		new Notice(`Image attached: ${filename}`);
	}

	private renderWelcome(): void {
		const md = "> Start typing below to begin your study session.";
		MarkdownRenderer.render(this.app, md, this.contentEl_, "", this);
	}

	private renderExistingMessages(): void {
		// Messages come in pairs: we skip user messages and render the combined view
		const msgs = this.currentSession.messages;
		let i = 0;
		while (i < msgs.length) {
			if (msgs[i].role === "user") {
				const userMsg = msgs[i];
				const assistantMsg = i + 1 < msgs.length && msgs[i + 1].role === "assistant" ? msgs[i + 1] : null;

				const div = this.contentEl_.createDiv();
				const title = userMsg.displayTitle || userMsg.content;

				const md = `---\n## ${title}`;
				MarkdownRenderer.render(this.app, md, div, "", this);

				if (assistantMsg) {
					const answerDiv = this.contentEl_.createDiv();
					let content = assistantMsg.content;
					// Strip TITLE line if present in stored content
					const ti = content.indexOf("TITLE:");
					if (ti !== -1) {
						const nl = content.indexOf("\n", ti);
						if (nl !== -1) content = content.slice(nl + 1).replace(/^\n+/, "");
					}
					MarkdownRenderer.render(this.app, content, answerDiv, "", this);
					i += 2;
				} else {
					i += 1;
				}
			} else {
				// Standalone assistant message (shouldn't happen normally)
				const div = this.contentEl_.createDiv();
				MarkdownRenderer.render(this.app, msgs[i].content, div, "", this);
				i += 1;
			}
		}
		this.scrollToBottom();
	}

	private async sendMessage(): Promise<void> {
		const text = this.inputEl.value.trim();
		if (!text) return;

		this.inputEl.value = "";

		const displayText = text.replace(/\[image attached: [^\]]+\]/g, "").trim() || "Analyze the attached image";

		// Wrap every prompt with TITLE reminder so it works on follow-ups too
		let prompt = `Remember: start your response with TITLE: <heading> on the first line. No commentary, no follow-up questions — just reference material.\n\n${text}`;

		if (this.pendingImages.length > 0) {
			const imagePaths = this.pendingImages.map(p => `Please read and analyze the image at: ${p}`).join("\n");
			prompt = `Remember: start your response with TITLE: <heading> on the first line. No commentary, no follow-up questions — just reference material.\n\n${imagePaths}\n\n${displayText}`;
			this.pendingImages = [];
		}

		// Store original prompt — don't render yet, wait for title
		this.currentOriginalPrompt = displayText;
		this.titleExtracted = false;
		this.extractedTitle = "";

		// Create user message (will update displayTitle later)
		const userMsg: ChatMessage = {
			role: "user",
			content: displayText,
			originalPrompt: displayText,
			timestamp: Date.now(),
		};
		this.currentSession.messages.push(userMsg);
		this.currentSession.lastActiveAt = Date.now();

		// Create header container (filled when title is extracted)
		this.headerEl = this.contentEl_.createDiv();

		// Create streaming container for the answer
		this.streamingEl = this.contentEl_.createDiv({ cls: "stealth-notes-streaming" });
		this.accumulatedText = "";

		// Send to Claude
		this.bridge.send(prompt, this.currentSession.claudeSessionId);

		this.inputEl.disabled = true;
		this.inputEl.placeholder = "Writing...";

		this.scrollToBottom();
	}

	private queueRender(): void {
		if (!this.renderQueued) {
			this.renderQueued = true;
			requestAnimationFrame(() => {
				this.doStreamingRender();
				this.renderQueued = false;
			});
		}
	}

	private getStrippedText(): string {
		const text = this.accumulatedText;
		const titleIdx = text.indexOf("TITLE:");
		if (titleIdx !== -1) {
			const newlineAfter = text.indexOf("\n", titleIdx);
			if (newlineAfter === -1) return ""; // TITLE line still incoming — hide everything
			return text.slice(newlineAfter + 1).replace(/^\n+/, "");
		}
		// No TITLE found yet — hide leading whitespace junk but show content
		return text.replace(/^\n+/, "");
	}

	private async doStreamingRender(): Promise<void> {
		if (this.streamingEl) {
			const displayText = this.getStrippedText();
			if (!displayText) return;
			this.streamingEl.empty();
			await MarkdownRenderer.render(
				this.app,
				displayText,
				this.streamingEl,
				"",
				this
			);
			this.scrollToBottom();
		}
	}

	private finalizeMessage(fullText: string): void {
		let answerContent = fullText;
		let title = this.extractedTitle;

		// Always strip TITLE line from content
		const titleIdx = fullText.indexOf("TITLE:");
		if (titleIdx !== -1) {
			const newlineAfter = fullText.indexOf("\n", titleIdx);
			if (newlineAfter !== -1) {
				if (!title) {
					title = fullText.slice(titleIdx + 6, newlineAfter).trim();
				}
				answerContent = fullText.slice(newlineAfter + 1).replace(/^\n+/, "");
			}
		}

		if (!title) {
			title = this.currentOriginalPrompt;
		}

		// Update the user message with the display title
		const userMsgs = this.currentSession.messages.filter(m => m.role === "user");
		const lastUser = userMsgs[userMsgs.length - 1];
		if (lastUser) {
			lastUser.displayTitle = title;
		}

		// Re-render header with final title
		if (this.headerEl) {
			this.headerEl.empty();
			const md = `---\n## ${title}`;
			MarkdownRenderer.render(this.app, md, this.headerEl, "", this);
		}

		// Final render of answer
		if (this.streamingEl) {
			this.streamingEl.empty();
			this.streamingEl.removeClass("stealth-notes-streaming");
			MarkdownRenderer.render(this.app, answerContent, this.streamingEl, "", this);
		}

		const assistantMsg: ChatMessage = {
			role: "assistant",
			content: answerContent,
			timestamp: Date.now(),
		};
		this.currentSession.messages.push(assistantMsg);
		this.currentSession.lastActiveAt = Date.now();

		this.streamingEl = null;
		this.headerEl = null;

		this.inputEl.disabled = false;
		this.inputEl.placeholder = "Add notes...";

		// Auto-copy to clipboard
		navigator.clipboard.writeText(answerContent).catch(() => {
			try {
				const { clipboard } = require("electron");
				clipboard.writeText(answerContent);
			} catch {
				// Silent fail
			}
		});

		this.plugin.saveSessions();
		this.scrollToBottom();
	}

	private scrollToBottom(): void {
		this.contentEl_.scrollTop = this.contentEl_.scrollHeight;
	}

	createNewSession(): void {
		this.currentSession = this.makeSession();
		this.plugin.sessions.push(this.currentSession);
		this.contentEl_.empty();
		this.renderWelcome();
		this.plugin.saveSessions();
	}

	private makeSession(): ChatSession {
		return {
			id: crypto.randomUUID(),
			claudeSessionId: null,
			title: "New Session",
			messages: [],
			createdAt: Date.now(),
			lastActiveAt: Date.now(),
		};
	}

	async onClose(): Promise<void> {
		this.bridge.destroy();
	}
}
