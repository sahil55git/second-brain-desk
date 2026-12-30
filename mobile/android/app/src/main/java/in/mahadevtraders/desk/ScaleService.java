package in.mahadevtraders.desk;

import android.app.*;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

/** Keep the existing Bluetooth supervisor process eligible while another app has focus. */
public final class ScaleService extends Service {
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        String channel = "scale-link";
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(channel, "Scale / ತೂಕ", NotificationManager.IMPORTANCE_LOW));
        }
        try {
            startForeground(4917, new NotificationCompat.Builder(this, channel)
                .setSmallIcon(R.drawable.ic_counter)
                .setContentTitle("Mahadev · Scale / ತೂಕ")
                .setContentText("Scale link active · ತೂಕ ಸಂಪರ್ಕ ಚಾಲನೆಯಲ್ಲಿದೆ")
                .setOngoing(true).build());
        } catch (RuntimeException denied) { stopSelf(); }
        return START_NOT_STICKY;
    }
}
