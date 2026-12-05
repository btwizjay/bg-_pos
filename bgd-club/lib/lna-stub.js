// qz-tray tries require('lna') inside a try/catch and connects normally when it fails. Failing here makes it
// skip the add-on (an empty module would look like a real one and break every connection).
throw new Error('lna is not bundled');
