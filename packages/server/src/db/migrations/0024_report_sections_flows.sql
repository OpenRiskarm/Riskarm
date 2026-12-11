-- 報告書の構成の付録に「遷移フローを含める」（flows）を追加した。保存済みの構成は含めない指定で補い、
-- 次の保存で flows が加わるだけの変更を更新履歴に残さない
UPDATE `domains`
SET `report_sections` = json_set(
  `report_sections`,
  '$[' || (
    SELECT `key` FROM json_each(`domains`.`report_sections`)
    WHERE json_extract(`value`, '$.kind') = 'appendix'
  ) || '].flows',
  json('false')
)
WHERE `report_sections` IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM json_each(`domains`.`report_sections`)
    WHERE json_extract(`value`, '$.kind') = 'appendix'
      AND json_type(`value`, '$.flows') IS NULL
  );
