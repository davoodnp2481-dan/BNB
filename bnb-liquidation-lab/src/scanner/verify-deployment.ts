import { JsonRpcProvider, isAddress } from "ethers";
import { readFileSync } from "node:fs";
import { config, assertReadOnlyConfig } from "../config.js";

async function main() {
  assertReadOnlyConfig();

  const manifest = JSON.parse(
    readFileSync("config/venus-core.json", "utf8")
  );

  const provider = new JsonRpcProvider(
    config.rpcUrl,
    config.chainId,
    { staticNetwork: true }
  );

  const network = await provider.getNetwork();

  if (Number(network.chainId) !== 56) {
    throw new Error("Connected network is not BNB Chain.");
  }

  const block = await provider.getBlockNumber();

  console.log("BNB Chain connected");
  console.log("Block:", block);

  let allPresent = true;

  for (const [name, address] of Object.entries(
    manifest.contracts as Record<string, string>
  )) {
    if (!isAddress(address)) {
      console.log(`[INVALID ADDRESS] ${name}`);
      allPresent = false;
      continue;
    }

    const code = await provider.getCode(address);

    if (code === "0x") {
      console.log(`[NO CONTRACT CODE] ${name}`);
      allPresent = false;
    } else {
      console.log(`[CODE FOUND] ${name}`);
      console.log("Address:", address);
      console.log("Bytecode length:", (code.length - 2) / 2);
    }
  }

  console.log("Checked at:", new Date().toISOString());
  console.log(
    "Result:",
    allPresent
      ? "All addresses contain contract code."
      : "Deployment verification failed."
  );

  console.log(
    "Manifest remains unverified until ABI and selector checks pass."
  );

  await provider.destroy();
}

main().catch((error) => {
  console.error("Deployment verification failed:", error);
  process.exitCode = 1;
});
