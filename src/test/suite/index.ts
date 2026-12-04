import * as path from "path";
import * as Mocha from "mocha";
import * as glob from "glob";

export function run(): Promise<void> {
    const mocha = new Mocha({ ui: "tdd", color: true, timeout: 20000 });
    const testsRoot = path.resolve(__dirname, "..");

    return new Promise((c, e) => {
        glob("**/**.test.js", { cwd: testsRoot }, (err, files) => {
            if (err) return e(err);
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
