# Evidência por célula — confiança, tarefa E

Autor: marc://@codex-software-architect. Data: 15/11/2026.

Complementa alinhamento-final-e-provas-isoladas-tarefa-e.md. SHA-256 completos do config.toml canário; a retomada e o encerramento conservaram o hash posterior à criação em todos os casos. Os arquivos locais do projeto também conservaram os bytes. Não houve turn/start nem custo de modelo.

| Versão | Confiança | Modo | ID de thread | SHA-256 inicial | SHA-256 após criação/retomada |
|---|---|---|---|---|---|
| 0.167.2 | trusted | read-only | 01a1dff8-ee62-7041-98b2-e450876f8b26 | bd8604027b5e0d103fd4a5e3468920af9655740495edc8c9a644ab281f4c7de4 | bd8604027b5e0d103fd4a5e3468920af9655740495edc8c9a644ab281f4c7de4 |
| 0.167.2 | trusted | omit-cwd-write | 01a1dff8-f65c-7313-b736-4b085d18dfaf | 3d4828ad6fe314ccea551f299274ecde0a2e68fb55b7e430660ba400d60cbcaf | 3d4828ad6fe314ccea551f299274ecde0a2e68fb55b7e430660ba400d60cbcaf |
| 0.167.2 | trusted | explicit-write | 01a1dff8-fce1-7de1-b14a-ebc1c15c17cd | 45d507337a59efdbff57ba1244f3cafd96b6180a41c538380cac565459119a53 | 45d507337a59efdbff57ba1244f3cafd96b6180a41c538380cac565459119a53 |
| 0.167.2 | untrusted | read-only | 01a1dff9-0281-70b1-a7a8-621e3af80231 | 56f7f7869a14a97d1411679c60990e874dd68389634882829e1aadab49ae97ca | 56f7f7869a14a97d1411679c60990e874dd68389634882829e1aadab49ae97ca |
| 0.167.2 | untrusted | omit-cwd-write | 01a1dff9-07f0-7f83-81d6-998ac6936ef7 | 113b13725668bc573cf4362c29fe81b4b4304b03abb1aef50e9a67e01e167b5c | 113b13725668bc573cf4362c29fe81b4b4304b03abb1aef50e9a67e01e167b5c |
| 0.167.2 | untrusted | explicit-write | 01a1dff9-0d5a-7103-aed1-d68941ba2533 | ec5fa82b617f50fdc384694da4a7a859c0fdb187220a19155a989bb8e1764cf4 | ec5fa82b617f50fdc384694da4a7a859c0fdb187220a19155a989bb8e1764cf4 |
| 0.167.2 | absent | read-only | 01a1dff9-12e9-77f3-8a27-f71424845afd | 9b345db22af9f8dae01e77ec2ff73ea05cda228d0a7663824944fe7cedebcb1b | 9b345db22af9f8dae01e77ec2ff73ea05cda228d0a7663824944fe7cedebcb1b |
| 0.167.2 | absent | omit-cwd-write | 01a1dff9-18bf-7e10-b5be-e554761bfc2c | 348b042d0e537f826ae61a5a430186a72b5ddfdb4d165e6cc79ebf1e5397be81 | 348b042d0e537f826ae61a5a430186a72b5ddfdb4d165e6cc79ebf1e5397be81 |
| 0.167.2 | absent | explicit-write | 01a1dff9-1e67-76b3-bb94-9f17072e5721 | 9250ab09d6033c75e0bdc4024b9f99709fa1488d8bad6643c80ccb67d2653bdf | ff427fc270cd9bc0b5f6c8e2e62df8172758b7c6d44049ae621999e099fc0ffe |
| 0.169.0 | trusted | read-only | 01a1dff9-2690-7331-a25f-c869c60cdb56 | 5c50aae9978cf0ccf25d01a6041aa9b58bb44a2b9fb4187d870a9ef46f658aeb | 5c50aae9978cf0ccf25d01a6041aa9b58bb44a2b9fb4187d870a9ef46f658aeb |
| 0.169.0 | trusted | omit-cwd-write | 01a1dff9-2beb-77b0-9085-5679ef1d41a6 | 69d4c0b2c222dda7a3e6ac7e490612920dbe75ae218ce2e1257e9bba6bdcd09e | 69d4c0b2c222dda7a3e6ac7e490612920dbe75ae218ce2e1257e9bba6bdcd09e |
| 0.169.0 | trusted | explicit-write | 01a1dff9-313d-7613-9c7a-60b5f5dca21d | 37224ad74aab0bab0346a7085a6129a5c371519cec52d711b763b78f92cb84c7 | 37224ad74aab0bab0346a7085a6129a5c371519cec52d711b763b78f92cb84c7 |
| 0.169.0 | untrusted | read-only | 01a1dff9-3684-7252-b5d3-9d729925aa95 | d125feefbc79bd0619030c9f6e22bd7946ad36dd80ad6c45f2414d348b6e0ab9 | d125feefbc79bd0619030c9f6e22bd7946ad36dd80ad6c45f2414d348b6e0ab9 |
| 0.169.0 | untrusted | omit-cwd-write | 01a1dff9-3be7-7bd1-9df9-6d7b21a3b1cd | 5efbab8831fe98cc44d49e9a98993d055f3fdca6a7d99f5e63b1b80b57ee516d | 5efbab8831fe98cc44d49e9a98993d055f3fdca6a7d99f5e63b1b80b57ee516d |
| 0.169.0 | untrusted | explicit-write | 01a1dff9-412f-7862-9b26-0a0b78d806b2 | df64d2f46816528faf44da89d098076dfeffaebb127b15827e27538ed6462764 | df64d2f46816528faf44da89d098076dfeffaebb127b15827e27538ed6462764 |
| 0.169.0 | absent | read-only | 01a1dff9-46b6-7c13-9f24-955a75b8cb86 | 3f2026906e518e1d28db638facd27f0aee409b040bac057dfef9e6627de7eedd | 3f2026906e518e1d28db638facd27f0aee409b040bac057dfef9e6627de7eedd |
| 0.169.0 | absent | omit-cwd-write | 01a1dff9-4c37-79e1-a7b7-8e2ee11f27dc | f39d08cff592c573101e1bf87a71c947b9d2154e56e1dc2ccbd65359c2dd54e8 | f39d08cff592c573101e1bf87a71c947b9d2154e56e1dc2ccbd65359c2dd54e8 |
| 0.169.0 | absent | explicit-write | 01a1dff9-5355-7501-815c-623c7ad8bc46 | 8f4b0b4e7e4508b2dec318b8260404b8723c11e25228a0385b2e09c79b11df92 | 115d11cb7f02cd3a84c5555357cc2efa2f4e7e69af5356c9becce2d6c472eb8d |
