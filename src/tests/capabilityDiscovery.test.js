const { CapabilityDiscovery } = require('../lib/capabilityDiscovery');

describe('Capability Discovery', () => {
  it('should log a non-binding capability discovery message', () => {
    const mockLog = jest.fn();
    const capabilityDiscovery = new CapabilityDiscovery(mockLog);
    capabilityDiscovery.discover();

    expect(mockLog).toHaveBeenCalledWith(expect.stringContaining('non-binding capability discovery'));
  });
});