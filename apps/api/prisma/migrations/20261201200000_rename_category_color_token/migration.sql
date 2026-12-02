-- 分类身份色受控值一次性改名：series-N -> palette-N，槽位与颜色不变。
-- 旧格式备份不再兼容；导入校验也只接受 palette-N。
UPDATE account_categories
SET colorToken = 'palette-' || substr(colorToken, 8)
WHERE colorToken IN (
  'series-1', 'series-2', 'series-3', 'series-4', 'series-5', 'series-6',
  'series-7', 'series-8', 'series-9', 'series-10', 'series-11', 'series-12',
  'series-13', 'series-14', 'series-15', 'series-16'
);

UPDATE transaction_categories
SET colorToken = 'palette-' || substr(colorToken, 8)
WHERE colorToken IN (
  'series-1', 'series-2', 'series-3', 'series-4', 'series-5', 'series-6',
  'series-7', 'series-8', 'series-9', 'series-10', 'series-11', 'series-12',
  'series-13', 'series-14', 'series-15', 'series-16'
);
