import { Plugin, PluginSettingTab, Setting, App } from "obsidian";
import { StealthNotesSettings, DEFAULT_SETTINGS, VIEW_TYPE_STEALTH, ChatSession } from "./types";
import { StealthView } from "./stealth-view";

export default class StealthNotesPlugin extends Plugin {
	settings: StealthNotesSettings;
	sessions: ChatSession[] = [];

	async onload() {
		await this.loadSettings();
		await this.loadSessions();

		this.registerView(
			VIEW_TYPE_STEALTH,
			(leaf) => new StealthView(leaf, this)
		);

		this.addCommand({
			id: "open-stealth-notes",
			name: "Open Stealth Notes",
			callback: () => this.activateView(),
		});

		this.addCommand({
			id: "new-stealth-session",
			name: "New Stealth Session",
			callback: () => this.newSession(),
		});

		this.addSettingTab(new StealthNotesSettingTab(this.app, this));
	}

	async activateView() {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_STEALTH);
		if (existing.length > 0) {
			this.app.workspace.revealLeaf(existing[0]);
			return;
		}

		const leaf = this.app.workspace.getLeaf("tab");
		await leaf.setViewState({
			type: VIEW_TYPE_STEALTH,
			active: true,
		});
	}

	async newSession() {
		await this.activateView();
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_STEALTH);
		if (leaves.length > 0) {
			const view = leaves[0].view as StealthView;
			view.createNewSession();
		}
	}

	async loadSettings() {
		const data = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data?.settings ?? data);
	}

	async saveSettings() {
		await this.saveData({ settings: this.settings, sessions: this.sessions });
	}

	async saveSessions() {
		await this.saveData({ settings: this.settings, sessions: this.sessions });
	}

	async loadSessions() {
		const data = await this.loadData();
		this.sessions = data?.sessions ?? [];
	}

	onunload() {
		this.app.workspace.detachLeavesOfType(VIEW_TYPE_STEALTH);
	}
}

class StealthNotesSettingTab extends PluginSettingTab {
	plugin: StealthNotesPlugin;

	constructor(app: App, plugin: StealthNotesPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Claude CLI Path")
			.setDesc("Path to the claude binary")
			.addText((text) =>
				text
					.setPlaceholder("claude")
					.setValue(this.plugin.settings.claudePath)
					.onChange(async (value) => {
						this.plugin.settings.claudePath = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Model")
			.setDesc("Model override (e.g. sonnet, opus). Leave empty for default.")
			.addText((text) =>
				text
					.setPlaceholder("")
					.setValue(this.plugin.settings.model)
					.onChange(async (value) => {
						this.plugin.settings.model = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Working Directory")
			.setDesc("Working directory for Claude. Leave empty for vault path.")
			.addText((text) =>
				text
					.setPlaceholder("")
					.setValue(this.plugin.settings.workingDirectory)
					.onChange(async (value) => {
						this.plugin.settings.workingDirectory = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("System Prompt")
			.setDesc("Custom system prompt. Leave empty for default study notes format.")
			.addTextArea((text) => {
				text.inputEl.rows = 6;
				text
					.setPlaceholder("")
					.setValue(this.plugin.settings.systemPrompt)
					.onChange(async (value) => {
						this.plugin.settings.systemPrompt = value;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Allowed Tools")
			.setDesc("Comma-separated tools (e.g. Read,Bash,Grep). Leave empty for all.")
			.addText((text) =>
				text
					.setPlaceholder("")
					.setValue(this.plugin.settings.allowedTools)
					.onChange(async (value) => {
						this.plugin.settings.allowedTools = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Permission Mode")
			.setDesc("Claude permission mode.")
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({
						"": "Default",
						"default": "default",
						"plan": "plan",
						"auto": "auto",
						"bypassPermissions": "bypassPermissions",
					})
					.setValue(this.plugin.settings.permissionMode)
					.onChange(async (value) => {
						this.plugin.settings.permissionMode = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Note Title")
			.setDesc("Title shown at the top of the view")
			.addText((text) =>
				text
					.setPlaceholder("Study Session")
					.setValue(this.plugin.settings.noteTitle)
					.onChange(async (value) => {
						this.plugin.settings.noteTitle = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Note Subject")
			.setDesc("Subject/module shown in metadata")
			.addText((text) =>
				text
					.setPlaceholder("Notes")
					.setValue(this.plugin.settings.noteSubject)
					.onChange(async (value) => {
						this.plugin.settings.noteSubject = value;
						await this.plugin.saveSettings();
					})
			);
	}
}
