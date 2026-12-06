// postgrest-js joins array arguments without quoting commas; pass one escaped array literal.
export const topicArray = topic => `{"${String(topic).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"}`;
