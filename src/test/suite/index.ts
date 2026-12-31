import * as path from "path";
import * as Mocha from "mocha";
import * as glob from "glob";
import { emular_foco } from "../foco";

/* As pastas de testes desta janela (ver runTest.ts) */
const TESTES = process.env.LSP_TESTES || "{suite,unidade}";
/* Só os arquivos com isto no nome; vazio, todos */
const SO = process.env.LSP_SO || "";

export async function run(): Promise<void> {
    await emular_foco();
    const mocha = new Mocha({ ui: "tdd", color: true, timeout: 20000 });
    const testsRoot = path.resolve(__dirname, "..");

    return new Promise((c, e) => {
        glob(`${TESTES}/**/*.test.js`, { cwd: testsRoot }, (err, files) => {
            if (err) return e(err);
            files = files.filter((f) => path.basename(f).includes(SO));
            if (!files.length) return e(new Error(`Nenhum teste em ${TESTES}`));
            files.forEach((f) => mocha.addFile(path.resolve(testsRoot, f)));
            try {
                mocha.run((failures) => {
                    if (failures > 0) e(new Error(`${failures} teste(s) falharam.`));
                    else c();
                });
            } catch (err) {
                e(err);
            }
        });
    });
}
