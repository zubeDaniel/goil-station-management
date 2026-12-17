// One rule for every place a password is set (new user, reset, own change).
function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 72) return 'Use at most 72 characters.';
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) return 'Use both letters and numbers.';
  return null;
}
module.exports = { passwordProblem };
