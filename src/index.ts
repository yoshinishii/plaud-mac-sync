import { Command } from "commander";
import { initCommand } from "./commands/init.js";
import { syncCommand } from "./commands/sync.js";
import { installAgentCommand } from "./commands/install-agent.js";
import { uninstallCommand } from "./commands/uninstall.js";

const program = new Command();

program
  .name("plaud-mac-sync")
  .description("PLAUD NotePin の録音を Mac のローカルフォルダに自動保存する CLI")
  .version("0.1.0");

program
  .command("init")
  .description("初回セットアップ (JWT、API キー、保存先等を対話入力)")
  .action(async () => {
    try {
      await initCommand();
    } catch (err) {
      console.error("init 失敗:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

program
  .command("sync")
  .description("PLAUD クラウドから未処理ファイルを同期")
  .option("--dry-run", "実ダウンロードせず対象ファイルをログ出力のみ")
  .action(async (opts: { dryRun?: boolean }) => {
    const r = await syncCommand({ dryRun: opts.dryRun });
    process.exit(r.exitCode);
  });

program
  .command("install-agent")
  .description("launchd にユーザー LaunchAgent を登録 (常駐化)")
  .action(async () => {
    try {
      await installAgentCommand();
    } catch (err) {
      console.error("install-agent 失敗:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

program
  .command("uninstall")
  .description("launchd 解除と Keychain 資格情報の削除")
  .option("-y, --yes", "確認プロンプトをスキップ")
  .action(async (opts: { yes?: boolean }) => {
    try {
      await uninstallCommand({ yes: opts.yes });
    } catch (err) {
      console.error("uninstall 失敗:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

await program.parseAsync(process.argv);
