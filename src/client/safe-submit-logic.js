// Which answers to a form post mean "the save didn't happen, keep the form":
// the server failing, or the session being gone. Anything else is a page to
// show (a redirect after saving, or the form again with its errors).
export const keepsForm = (status) => status >= 500 || status === 401 || status === 403;
