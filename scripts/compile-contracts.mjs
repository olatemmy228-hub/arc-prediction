import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import solc from "solc";

const rootDir = process.cwd();
const contractFile = path.join(rootDir, "contracts", "ArcPredictionMarket.sol");
const artifactDir = path.join(rootDir, "artifacts");
const generatedDir = path.join(rootDir, "src", "lib", "generated");

async function main() {
  const source = await readFile(contractFile, "utf8");

  const input = {
    language: "Solidity",
    sources: {
      "ArcPredictionMarket.sol": {
        content: source,
      },
    },
    settings: {
      evmVersion: "paris",
      optimizer: {
        enabled: true,
        runs: 200,
      },
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
        },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));

  if (output.errors?.length) {
    const warnings = output.errors.filter((error) => error.severity === "warning");
    const errors = output.errors.filter((error) => error.severity === "error");

    warnings.forEach((warning) => {
      console.warn(warning.formattedMessage);
    });

    if (errors.length > 0) {
      throw new Error(errors.map((error) => error.formattedMessage).join("\n"));
    }
  }

  const compiled = output.contracts?.["ArcPredictionMarket.sol"]?.["ArcPredictionMarket"];
  if (!compiled) {
    throw new Error("ArcPredictionMarket contract output was not generated.");
  }

  const bytecode = `0x${compiled.evm.bytecode.object}`;
  const deployedBytecode = `0x${compiled.evm.deployedBytecode.object}`;
  const artifact = {
    contractName: "ArcPredictionMarket",
    abi: compiled.abi,
    bytecode,
    deployedBytecode,
  };

  await mkdir(artifactDir, { recursive: true });
  await mkdir(generatedDir, { recursive: true });

  await writeFile(
    path.join(artifactDir, "ArcPredictionMarket.json"),
    `${JSON.stringify(artifact, null, 2)}\n`,
    "utf8",
  );

  const generatedSource = `export const arcPredictionMarketAbi = ${JSON.stringify(
    compiled.abi,
    null,
    2,
  )} as const;

export const arcPredictionMarketBytecode = "${bytecode}" as const;
export const arcPredictionMarketDeployedBytecode = "${deployedBytecode}" as const;
`;

  await writeFile(
    path.join(generatedDir, "arcPredictionMarket.ts"),
    `${generatedSource}\n`,
    "utf8",
  );

  console.log("Compiled ArcPredictionMarket.sol");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
