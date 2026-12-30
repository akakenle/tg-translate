import {webA} from './adapters/weba';
import {webK} from './adapters/webk';
import {Controller} from './controller';
import {installKeyGuard} from './keys';

// 必须最先执行：按键拦截要排在页面自己的监听之前
installKeyGuard();
new Controller([webK, webA]).start();
