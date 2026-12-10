// Prints this computer's network addresses (handy for development). Players never use these:
// they join through the public address and the 4-digit room code.
import { lanAddresses } from './network.js';

const port = process.env.PORT || 3000;
const found = lanAddresses();
if (!found.length) {
  console.log('No network address found. The app is still reachable at http://localhost:' + port);
} else {
  console.log('Addresses of this computer:\n');
  for (const { name, address } of found) console.log(`  http://${address}:${port}   (${name})`);
}
