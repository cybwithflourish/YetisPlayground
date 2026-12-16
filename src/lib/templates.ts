// SPDX-License-Identifier: GPL-3.0-only

import { fullStackTemplate } from './templates-fullstack';

export const templates = {
  blank: {
    name: "Blank project",
    files: {
      "Move.toml": `[package]
name = "blank"
version = "0.0.1"
edition = "2024"

[addresses]
blank = "0x0"

[dependencies]
Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }`,
      "sources/blank.move": "",
    }
  },
  helloWorld: {
    name: "Hello World",
    files: {
      "Move.toml": `[package]
name = "hello_world"
version = "0.0.1"
edition = "2024"

[addresses]
hello_world = "0x0"

[dependencies]
Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }`,
      "sources/hello.move": `module hello_world::hello {
    public fun say_hello(_ctx: &mut TxContext): vector<u8> {
        b"Hello from YetiPlayground!"
    }
}`
    }
  },
  tested: {
    name: "Tested greeting",
    files: {
      "Move.toml": `[package]
name = "hello_tested"
version = "0.0.1"
edition = "2024"

[addresses]
hello_tested = "0x0"

[dependencies]
Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }`,
      "sources/greeting.move": `module hello_tested::greeting {
    public fun message(): vector<u8> {
        b"Hello from YetiPlayground!"
    }

    #[test]
    fun message_is_hello() {
        assert!(message() == b"Hello from YetiPlayground!", 0);
    }
}`
    }
  },
  fullStack: fullStackTemplate,
};
