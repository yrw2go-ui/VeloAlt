-- 🦙 Llama as a brain: the database only allowed a fixed list of brain names, so picking it was refused.
alter table users drop constraint if exists users_chat_model_check;
alter table users add constraint users_chat_model_check check (chat_model in ('claude', 'qwen', 'deepseek', 'kimi', 'llama'));
alter table chat_characters drop constraint if exists chat_characters_brain_check;
alter table chat_characters add constraint chat_characters_brain_check check (brain in ('', 'claude', 'qwen', 'qwen2', 'deepseek', 'kimi', 'qwen-chain', 'llama'));
alter table pica_accounts drop constraint if exists pica_accounts_brain_check;
alter table pica_accounts add constraint pica_accounts_brain_check check (brain in ('', 'claude', 'qwen', 'qwen2', 'deepseek', 'kimi', 'qwen-chain', 'llama'));
