/** 対象メソッドの表示。空は全メソッドに適用することを表す */
export const formatMethods = (methods: readonly string[]): string =>
  methods.length > 0 ? methods.join(", ") : "すべて";
