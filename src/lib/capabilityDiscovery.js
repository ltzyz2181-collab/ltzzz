class CapabilityDiscovery {
  constructor(log) {
    this.log = log;
  }

  discover() {
    this.log('This is a non-binding capability discovery test. No real orders, commitments, or payments are involved.');
  }
}

module.exports = { CapabilityDiscovery };