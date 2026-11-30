-- 分类身份色：受控 token（series-1..series-16），null = 系统按 id 稳定分槽 / 二级继承一级
ALTER TABLE account_categories ADD COLUMN colorToken TEXT;
ALTER TABLE transaction_categories ADD COLUMN colorToken TEXT;
