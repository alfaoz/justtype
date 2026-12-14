// A slate's title is its first line, and a first line can be a whole book
// (one line of 200,000 letters, pasted). Past a couple of hundred letters a
// title is never read, and a line that long is more than the page can lay
// out: the list showed only its "…". So a title keeps its first 200.
export const TITLE_MAX = 200;
export const capTitle = (title) => {
  if (typeof title !== 'string' || title.length <= TITLE_MAX) return title;
  return `${title.slice(0, TITLE_MAX).trimEnd()}…`;
};
