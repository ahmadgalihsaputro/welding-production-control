export function assertApprovedUatIdentity(identity) {
  if (
    identity?.database !== 'wpc_test_20261220_remediation' ||
    identity?.schema !== 'public' ||
    identity?.address !== '127.0.0.1' ||
    Number(identity?.port) !== 5433
  ) {
    throw new Error('UAT fixture DB identity does not match the approved loopback target.')
  }
}
