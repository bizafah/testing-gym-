import config from '../config.js';
import { gateway } from '../gateway.js';

export default {
  fetch(request) {
    return gateway(request, config);
  },
};
