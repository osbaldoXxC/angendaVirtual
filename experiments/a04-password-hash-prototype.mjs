import assert from "node:assert/strict";
import { argon2, randomBytes } from "node:crypto";

function derive(algorithm, parameters) {
  return new Promise((resolve, reject) => {
    argon2(algorithm, parameters, (error, tag) => {
      if (error) reject(error);
      else resolve(tag);
    });
  });
}

const rfcTag = await derive("argon2id", {
  message: Buffer.alloc(32, 1),
  nonce: Buffer.alloc(16, 2),
  secret: Buffer.alloc(8, 3),
  associatedData: Buffer.alloc(12, 4),
  memory: 32,
  passes: 3,
  parallelism: 4,
  tagLength: 32,
});
assert.equal(
  rfcTag.toString("hex"),
  "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659",
);
console.log("RFC 9106 §5.3 Argon2id vector: PASS");

const demoPassword = Buffer.from(
  "fictional password for isolated test",
  "utf8",
);
const parameters = {
  memory: 19 * 1024,
  passes: 2,
  parallelism: 1,
  tagLength: 32,
};
const firstSalt = randomBytes(16);
const secondSalt = randomBytes(16);
assert.notDeepEqual(firstSalt, secondSalt);

const firstTag = await derive("argon2id", {
  ...parameters,
  message: demoPassword,
  nonce: firstSalt,
});
const secondTag = await derive("argon2id", {
  ...parameters,
  message: demoPassword,
  nonce: secondSalt,
});
assert.notDeepEqual(firstTag, secondTag);
console.log("Synthetic password uses distinct 16-byte salts: PASS");
console.log(
  "Candidate parameters: Argon2id, 19 MiB, 2 passes, 1 lane, 32-byte tag",
);
console.log("No password, salt, or derived tag is printed or persisted.");
